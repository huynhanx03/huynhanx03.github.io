---
title: "Atomic và mô hình bộ nhớ Go: công bố dữ liệu đúng cách"
category: "Go"
tags: ["golang", "concurrency", "atomic", "memory-model", "synchronization"]
description: "Theo dấu atomic Store và Load để hiểu publication, happens-before, snapshot bất biến và giới hạn của atomic khi invariant gồm nhiều field."
updated: 2026-11-28
translationKey: "go/atomics-and-memory-ordering"
---

Một service đọc cấu hình ở mỗi request, trong khi một tác vụ khác thỉnh thoảng nạp cấu hình mới. Người đọc cần thấy một phiên bản có thật: chẳng hạn endpoint và số lần retry cùng thuộc cấu hình phiên bản 8. Nếu ta cập nhật từng field ngay trên object đang được dùng, một request có thể nhìn thấy nửa cũ nửa mới. Một atomic pointer cho phép chuẩn bị snapshot riêng rồi đổi con trỏ đang được công bố bằng một thao tác.

Atomic rất hữu ích khi ta chọn đúng phạm vi của nó. Mỗi phép atomic bảo vệ một giá trị atomic; nó không tự làm nhiều biến thành một transaction. Để dùng nó đúng, ta cần theo được quan hệ giữa thao tác ghi, thao tác đọc và dữ liệu mà con trỏ đó trỏ tới.

## Atomic làm một thao tác trên một giá trị trở nên không thể xen giữa

`sync/atomic` cung cấp các phép như `Load`, `Store`, `Add`, `Swap` và `CompareAndSwap` (CAS). Mỗi phép được xác định là atomic đối với chính giá trị mà nó thao tác. Ví dụ, `Add(1)` không tách thành một lần đọc bình thường, một phép cộng rồi một lần ghi bình thường để goroutine khác chen vào giữa.

Các kiểu có tên như `atomic.Int64`, `atomic.Bool` và `atomic.Pointer[T]` có từ Go 1.19. Chúng làm rõ loại giá trị và buộc code dùng API atomic để đọc/ghi trường bên trong:

| Phép | Thao tác trên một giá trị | Kết quả cần hiểu |
| --- | --- | --- |
| `Load` | Đọc hiện trạng | Trả về một giá trị đã được nạp atomically; không khóa các field khác |
| `Store` | Thay bằng giá trị mới | Công bố một giá trị mới; không cập nhật sâu object được trỏ tới |
| `Add` | Cộng một lượng | Thực hiện read-modify-write atomically trên một số |
| `Swap` | Ghi giá trị mới | Đồng thời trả về giá trị cũ |
| `CompareAndSwap` | So sánh rồi ghi nếu còn khớp | Cả điều kiện và lần ghi trên đúng giá trị đó là một thao tác atomic |

Các atomic trong Go đều có ngữ nghĩa **sequentially consistent**. Go không đưa ra các chế độ relaxed memory order như một số ngôn ngữ khác. Nếu atomic operation A được operation B quan sát, A synchronizes before B. Phần mô hình bộ nhớ bên dưới sẽ nối quan hệ này với các field dữ liệu thường.

Atomic không phải lời hứa rằng chương trình nhanh hơn hoặc mọi thao tác luôn được triển khai lock-free. Package mô tả đây là primitive mức thấp và khuyên dùng channel hoặc các công cụ `sync` cho phần lớn việc đồng bộ thông thường. Chỉ chọn atomic khi giao thức dữ liệu phù hợp, rồi đo workload thật nếu hiệu năng là lý do.

## Công bố một snapshot cấu hình

Một mô hình dễ theo dõi là xây phiên bản mới mà reader chưa nhìn thấy, sau đó lưu một con trỏ tới nó. Sau khi công bố, không sửa snapshot nữa:

```go
type Config struct {
	Version    uint64
	Endpoint   string
	MaxRetries int
}

type ConfigStore struct {
	current atomic.Pointer[Config]
}

func (s *ConfigStore) Publish(next Config) {
	snapshot := new(Config)
	*snapshot = next
	s.current.Store(snapshot)
}

func (s *ConfigStore) Load() (Config, bool) {
	snapshot := s.current.Load()
	if snapshot == nil {
		return Config{}, false
	}
	return *snapshot, true
}
```

Đoạn trích dùng `sync/atomic`. `Config` cố ý chỉ có các giá trị bất biến hoặc sao chép an toàn như số và string; giả định `Publish` không đồng thời được gọi bởi nhiều writer. Lần `Load` đầu có thể thấy nil vì zero value của `atomic.Pointer` là nil. Caller cần quyết định chưa có cấu hình thì chờ, dùng mặc định hay trả lỗi.

`Publish` điền snapshot trước `Store`. `Load` đọc con trỏ đúng một lần rồi trả bản sao của struct. Reader giữ toàn bộ field trong cùng một phiên bản. Nếu sau này `Config` chứa map, slice hoặc pointer tới object mutable, phép copy struct chỉ sao chép tham chiếu; phải deep-copy dữ liệu đó hoặc thiết kế ownership để không ai sửa phần dữ liệu đã công bố.

Mỗi lần đọc nên giữ một snapshot cục bộ. Đừng nạp pointer riêng cho từng field: writer có thể công bố phiên bản mới ở giữa các lần `Load`, khiến một request ghép `Endpoint` của phiên bản 7 với `MaxRetries` của phiên bản 8. Nếu có nhiều writer, atomic store vẫn tránh data race trên con trỏ nhưng thứ tự Store cuối cùng không nhất thiết là version mới nhất về nghiệp vụ; serialize writer hoặc định nghĩa giao thức kiểm tra version.

## Vì sao reader thấy được các field đã chuẩn bị

Giả sử writer chuẩn bị phiên bản 8 trong memory rồi mới lưu pointer. Reader gọi `Load` và nhận đúng pointer mà lần `Store` ấy công bố:

```text
writer: ghi Version=8 và MaxRetries=4
        → atomic Store(pointer-to-v8)
        → atomic Load() trả pointer-to-v8
        → reader đọc Version và MaxRetries
```

Các ghi field đứng trước Store theo thứ tự chương trình. Atomic Load quan sát Store đó, nên Store synchronizes before Load. Theo tính bắc cầu của happens-before, các lần ghi khởi tạo snapshot xảy ra trước những lần đọc sau Load. Đây là **publication**: thao tác atomic công bố một object đã được dựng xong để goroutine khác đọc.

Publication không phải khóa bao quanh mọi lần truy cập về sau. An toàn của ví dụ còn dựa vào việc writer không sửa object sau Store. Nếu writer đổi `snapshot.MaxRetries` trong lúc reader đọc, atomic pointer vẫn được tải an toàn nhưng field thường bị truy cập đồng thời mà không đồng bộ. Tương tự, nếu field chứa map hoặc slice rồi writer sửa các phần tử bên trong sau publication, pointer atomic không bảo vệ phần dữ liệu mutable đó.

Trong Go, **happens-before** là quan hệ bắc cầu kết hợp thứ tự chương trình trong mỗi goroutine với các cạnh đồng bộ được đặc tả. Nó cho ta biết một lần ghi nào được bảo đảm nhìn thấy ở lần đọc khác. Với atomic, Go quy định mọi atomic operations hành xử như thể được thực hiện theo một thứ tự sequentially consistent; operation đọc quan sát một operation ghi tạo cạnh synchronizes-before tương ứng.

Tài liệu bộ nhớ cũng nói chương trình không có data race có thể được giải thích bằng một thứ tự tuần tự phù hợp. Điều đó không buộc mọi lần chạy chọn cùng một interleaving. Hai kết quả hợp lệ vẫn có thể khác nhau nếu nhiều thao tác độc lập chưa được sắp thứ tự nghiệp vụ. Race-free là nền tảng để lập luận; nó không tự định nghĩa thứ tự mà sản phẩm mong muốn.

## Atomic pointer giữ nguyên một phiên bản khi cấu hình đổi

Giả sử reader đã nạp con trỏ phiên bản 7. Writer dựng bản sao phiên bản 8 rồi Store pointer mới. Reader đó vẫn giữ pointer tới phiên bản 7; request bắt đầu sau đó có thể nạp phiên bản 8. Vì snapshot cũ không bị sửa và còn được reader tham chiếu, cả hai request đều đọc được một phiên bản đầy đủ. Go giữ object cũ còn reachable trong bộ nhớ; ta không phải tự thu hồi vùng nhớ như khi quản lý pointer thủ công.

Điều này phù hợp với cấu hình được đọc thường xuyên, cập nhật ít và có thể thay toàn bộ snapshot. Nó không tự bảo vệ side effect của `Publish`, cũng không quyết định writer nào được quyền công bố phiên bản. Nếu việc cập nhật tạo ra tài nguyên ngoài như file descriptor, kết nối hay subscription, vòng đời cleanup các tài nguyên cũ vẫn cần thiết kế riêng.

## Hai atomic không tạo một transaction cho hai field

Giả sử invariant của một ví tiền là `available + reserved = 100`. Ta lưu hai số bằng hai atomic riêng và chuyển 30 đơn vị từ available sang reserved:

```go
var available atomic.Int64
var reserved atomic.Int64

available.Store(100)
reserved.Store(0)

// Writer chuyển 30 đơn vị:
available.Store(70)
reserved.Store(30)

// Reader lấy snapshot:
a := available.Load()
r := reserved.Load()
```

Mọi lần truy cập trong ví dụ đều atomic, nên hai field này không bị data race theo giả định không có truy cập thường nào khác. Nhưng mỗi field có thứ tự riêng trong lịch tuần tự nhất quán:

| Bước | Reader | Writer | Giá trị sau bước |
| --- | --- | --- | --- |
| 0 | | | `(available=100, reserved=0)` |
| 1 | Đọc `available`, nhận `100` | | `(100, 0)` |
| 2 | | Ghi `available=70` | `(70, 0)` |
| 3 | | Ghi `reserved=30` | `(70, 30)` |
| 4 | Đọc `reserved`, nhận `30` | | Reader ghép `(100, 30)` |

Reader thấy tổng `130` dù trạng thái ổn định trước và sau đều có tổng `100`. Go không vi phạm bảo đảm sequential consistency: lịch đọc/ghi trên là một thứ tự hợp lệ. Sai lầm là nghĩ hai `Load` tạo một snapshot đồng thời.

Nếu invariant cần nhìn thấy hai field cùng lúc, bảo vệ cả cập nhật và lần đọc bằng cùng mutex hoặc công bố một object snapshot bất biến qua một atomic pointer. Dùng hai atomic riêng chỉ phù hợp khi mỗi giá trị có thể được đọc độc lập mà không cần một giao dịch chung.

## CAS giải quyết một điều kiện cập nhật trên một giá trị

Một quota đơn lẻ có thể cần kiểm tra số dư rồi trừ một đơn vị mà không để hai caller cùng tiêu thụ đơn vị cuối:

```go
func takeOne(quota *atomic.Int64) bool {
	for {
		old := quota.Load()
		if old <= 0 {
			return false
		}
		if quota.CompareAndSwap(old, old-1) {
			return true
		}
	}
}
```

Nếu một goroutine đổi quota sau `Load` nhưng trước CAS, giá trị không còn bằng `old`, nên CAS trả false. Vòng lặp đọc state mới rồi thử lại. Nếu quota vẫn dương và CAS thành công, phép kiểm tra điều kiện cùng lần giảm quota được thực hiện trên một giá trị atomic. `old > 0` cũng khiến phép trừ trong ví dụ không đi qua 0.

Đoạn lặp phải tính lại từ state mới sau mỗi lần thất bại. Không đặt email, charge tiền hoặc side effect không thể lặp bên trong vòng CAS: một lần thử thất bại có thể khiến thân vòng chạy lại. CAS cho ta một thao tác conditional update trên đúng một atomic value; nó không khóa object khác và không đảm bảo mọi goroutine chờ đều thắng công bằng.

## Chọn atomic hay mutex theo invariant

Atomic hợp khi thao tác có ranh giới nhỏ, thường là bộ đếm, cờ, trạng thái một word hoặc thay thế snapshot bất biến. Mutex thường dễ giải thích hơn khi một quy tắc cần đọc và cập nhật nhiều field cùng nhau. Channel phù hợp khi ta đang chuyển công việc hoặc kết quả giữa các goroutine. [Bài race và race condition](/vi/notes/fundamentals/concurrency_race/) cho thấy vì sao không có data race vẫn có thể phá invariant; [bài về mutex](/vi/notes/go/mutexes-rwmutex-and-shared-state/) phân tích ranh giới bảo vệ nhiều field.

Các kiểu atomic có zero value dùng được và không được copy sau lần dùng đầu tiên. Đặt chúng ở địa chỉ ổn định, thường là field của service được truyền bằng pointer. `atomic.Value` phù hợp khi cần thay một giá trị có concrete type nhất quán; mọi lần Store phải dùng cùng concrete type và không được Store nil. Với một `*Config` đã biết kiểu, `atomic.Pointer[Config]` diễn đạt hợp đồng trực tiếp hơn.

Đừng đoán atomic sẽ nhanh hơn mutex. Cạnh tranh, cache coherence, số writer, cách reader dùng dữ liệu và chi phí tạo snapshot đều ảnh hưởng kết quả. Trước hết chọn cơ chế khiến invariant dễ kiểm tra; chỉ tối ưu sau khi benchmark đại diện chỉ ra chi phí cần giải quyết.

## Tự kiểm tra

Một tác vụ cập nhật `available` từ 100 xuống 70 rồi cập nhật `reserved` từ 0 lên 30. Cả hai field đều là atomic. Reader đọc `available=100` trước hai lần Store và đọc `reserved=30` sau hai lần Store. Đây có phải kết quả hợp lệ theo API không, và invariant tổng 100 có được bảo vệ không?

**Đây là lịch đọc/ghi hợp lệ; invariant không được bảo vệ.** Mỗi thao tác riêng vẫn tuần tự nhất quán, nhưng hai lần đọc không gắn với nhau thành snapshot. Dùng mutex chung hoặc thay cả cặp bằng một snapshot bất biến được công bố qua một atomic pointer.

## Nguồn đọc và phạm vi áp dụng

- *100 Go Mistakes*, chương 8, phần 8.4.2 “The Go memory model”, PDF pp.199–201: thứ tự trong một goroutine; khởi tạo và kết thúc goroutine; channel send/receive/close; khác biệt buffered và unbuffered; quan hệ happens-before. Phần nền về data race và race condition vẫn thuộc [bài race](/vi/notes/fundamentals/concurrency_race/).
- *Clean Code*, ấn bản 2, Chương 22, “Know Your Language and Library”, PDF p.475: cần kiểm tra hợp đồng của từng thư viện concurrent thay vì suy ra từ tên hoặc mức độ phổ biến. Sách bàn về Java; hợp đồng của Go atomics dưới đây lấy từ tài liệu Go chính thức.
- [`sync/atomic`](https://pkg.go.dev/sync/atomic@go1.27.4) — kiểu atomic, phép Load/Store/Add/Swap/CAS, `atomic.Pointer`, `atomic.Value` và ngữ nghĩa sequential consistency; tài liệu Go 1.27.4, truy cập ngày 28/11/2026.
- [Go memory model](https://go.dev/ref/mem) — synchronizes-before giữa atomic operations, happens-before và sequential consistency; trang được ghi ngày 6/6/2022, truy cập ngày 28/11/2026.
- [Go 1.19 Release Notes](https://go.dev/doc/go1.19) — giới thiệu các kiểu atomic như `atomic.Int64` và `atomic.Pointer[T]`.

Ví dụ được suy luận từ trang sách và hợp đồng chính thức, không được chạy trong lượt viết này. Bài chỉ công bố snapshot trong một process; transaction qua nhiều service hoặc quy trình reload có side effect cần một giao thức ở tầng ứng dụng.

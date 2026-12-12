---
title: "Builder, Prototype và cấu hình phức tạp"
category: "Go"
tags: ["golang", "design-patterns", "builder", "prototype", "configuration"]
description: "Dựng cấu hình qua nhiều bước, bắt đầu từ template, xác định nơi validation thuộc về và hiểu vì sao shallow copy không tạo snapshot độc lập trong Go."
updated: 2026-11-27
translationKey: "go/builder-and-prototype-data-construction"
---

Một job chạy ban đêm cần danh sách nguồn dữ liệu, nhãn phân loại, lịch retry và một số metadata. Cấu hình có thể bắt đầu từ mặc định của hệ thống, kế thừa template của tổ chức rồi nhận phần sửa đổi từ request. Ta cần gom các bước đó thành một giá trị nhất quán, sau đó service kiểm tra caller có được dùng các nguồn ấy hay không.

Nếu nhồi toàn bộ quy trình vào một lời gọi constructor dài, thứ tự và quan hệ giữa các tham số khó nhìn. Nếu sao chép một template bằng phép gán struct rồi sửa map hoặc slice, bản gốc và bản mới có thể vẫn chia sẻ cùng dữ liệu. Builder và Prototype giúp giải quyết hai vấn đề khác nhau: **Builder dựng sản phẩm qua các bước; Prototype bắt đầu từ một sản phẩm mẫu.**

Bạn nên biết [struct](/vi/notes/go/structs/), [slice](/vi/notes/go/slices/), [map](/vi/notes/go/maps/) và [xử lý lỗi](/vi/notes/go/errors/). Bài trước về [cấu tạo object và lựa chọn constructor](/vi/notes/go/factories-and-resource-construction/) giải thích khi nào Config struct, Builder hay functional options phù hợp; bài này tập trung vào staged construction và độ sâu của bản sao.

## Builder trong sách tách quy trình dựng khỏi sản phẩm

Trong ví dụ của *Head First Design Patterns, Second Edition*, một kế hoạch du lịch có thể gồm nhiều ngày; mỗi ngày có thể có khách sạn, vé, bữa ăn hoặc sự kiện khác nhau. Không phải khách nào cũng cần cùng một cấu trúc. Thay vì để client tự sửa trực tiếp một cây object phức tạp, sách dùng Builder để nhận các bước như tạo ngày, thêm khách sạn, đặt vé và cuối cùng lấy `VacationPlanner`.

Các vai trò trả lời những câu hỏi khác nhau:

- **Client** biết muốn dựng kế hoạch nào và ra lệnh theo từng bước.
- **Builder contract** nêu những bước client được phép yêu cầu.
- **Concrete Builder** biết cách tạo các phần tử thật và giữ trạng thái đang dựng.
- **Product** là kế hoạch hoàn chỉnh mà client lấy sau khi kết thúc.

Khác factory thường tạo sản phẩm trong một bước, Builder tách quy trình dựng nhiều bước khỏi cách biểu diễn sản phẩm. Client gọi builder qua một contract trừu tượng; thay concrete builder có thể tạo representation khác mà không buộc client biết cấu trúc bên trong, miễn là builder mới vẫn đáp ứng contract. Sách cũng nêu mặt trái: so với Factory, client phải biết nhiều hơn về các bước dựng và kiến thức domain cần để chọn chúng; Builder thường hữu ích khi sản phẩm phức tạp hoặc là một cấu trúc composite.

Trong Go, Builder không cần mô phỏng cây kế thừa của Java. Một kiểu ở package application/service có thể giữ cấu hình đang hình thành, cung cấp các thao tác có nghĩa, rồi trả một `JobConfig` thuần dữ liệu khi `Build` thành công. Các quy tắc domain phụ thuộc trạng thái hệ thống vẫn thuộc service/use-case, không phải struct cấu hình.

## Dựng cấu hình theo thứ tự rõ ràng

Giả sử hệ thống tạo job từ ba nguồn, theo thứ tự mức độ cụ thể tăng dần: mặc định hệ thống, template của tổ chức, rồi các thay đổi được request cho phép. “Giá trị sau ghi đè giá trị trước” chỉ đúng với field mà chính sách cho phép ghi đè; có field cần gộp danh sách, field khác phải báo xung đột. Quy tắc hợp nhất phải được quyết định trước khi dựng object.

Builder trong ví dụ sau kiểm tra điều kiện cấu trúc mà nó biết ngay: tên phải có giá trị, phải có ít nhất một source và số lần retry phải dương. `JobConfig` và `RetryPolicy` chỉ mang dữ liệu. Các method builder nằm ở luồng khởi tạo, còn quyền sử dụng source, quota hiện tại hay trạng thái hệ thống sẽ được kiểm tra sau ở `JobService`.

~~~go
package jobs

import (
	"errors"
	"strings"
	"time"
)

var ErrIncompleteJobConfig = errors.New("incomplete job configuration")

type RetryPolicy struct {
	MaxAttempts int
	Delays      []time.Duration
}

type JobConfig struct {
	Name      string
	SourceIDs []string
	Labels    map[string]string
	Metadata  map[string][]string
	Retry     RetryPolicy
}

type JobConfigBuilder struct {
	config JobConfig
}

func NewJobConfigBuilder(name string) *JobConfigBuilder {
	return &JobConfigBuilder{config: JobConfig{
		Name:     name,
		Labels:   make(map[string]string),
		Metadata: make(map[string][]string),
		Retry: RetryPolicy{
			MaxAttempts: 3,
			Delays:      []time.Duration{time.Second, 5 * time.Second},
		},
	}}
}

func NewJobConfigBuilderFrom(template JobConfig) *JobConfigBuilder {
	return &JobConfigBuilder{config: cloneJobConfig(template)}
}

func (b *JobConfigBuilder) AddSource(id string) *JobConfigBuilder {
	b.config.SourceIDs = append(b.config.SourceIDs, id)
	return b
}

func (b *JobConfigBuilder) SetLabel(key, value string) *JobConfigBuilder {
	if b.config.Labels == nil {
		b.config.Labels = make(map[string]string)
	}
	b.config.Labels[key] = value
	return b
}

func (b *JobConfigBuilder) AddMetadata(key string, values ...string) *JobConfigBuilder {
	if b.config.Metadata == nil {
		b.config.Metadata = make(map[string][]string)
	}
	b.config.Metadata[key] = append(b.config.Metadata[key], values...)
	return b
}

func (b *JobConfigBuilder) SetRetry(policy RetryPolicy) *JobConfigBuilder {
	policy.Delays = cloneDurations(policy.Delays)
	b.config.Retry = policy
	return b
}

func (b *JobConfigBuilder) Build() (JobConfig, error) {
	if strings.TrimSpace(b.config.Name) == "" ||
		len(b.config.SourceIDs) == 0 ||
		b.config.Retry.MaxAttempts <= 0 {
		return JobConfig{}, ErrIncompleteJobConfig
	}
	return cloneJobConfig(b.config), nil
}

func cloneJobConfig(src JobConfig) JobConfig {
	dst := src
	dst.SourceIDs = cloneStrings(src.SourceIDs)
	dst.Labels = cloneLabels(src.Labels)
	dst.Metadata = cloneMetadata(src.Metadata)
	dst.Retry.Delays = cloneDurations(src.Retry.Delays)
	return dst
}

func cloneStrings(src []string) []string {
	if src == nil {
		return nil
	}
	dst := make([]string, len(src))
	copy(dst, src)
	return dst
}

func cloneDurations(src []time.Duration) []time.Duration {
	if src == nil {
		return nil
	}
	dst := make([]time.Duration, len(src))
	copy(dst, src)
	return dst
}

func cloneLabels(src map[string]string) map[string]string {
	if src == nil {
		return nil
	}
	dst := make(map[string]string, len(src))
	for key, value := range src {
		dst[key] = value
	}
	return dst
}

func cloneMetadata(src map[string][]string) map[string][]string {
	if src == nil {
		return nil
	}
	dst := make(map[string][]string, len(src))
	for key, values := range src {
		dst[key] = cloneStrings(values)
	}
	return dst
}
~~~

Các helper clone nằm trong cùng package với service/builder để trách nhiệm sao chép không bị gắn nhầm vào model. `Build` trả một bản tách khỏi trạng thái builder; gọi `Build` lần nữa rồi sửa builder không làm thay đổi kết quả lần trước. `NewJobConfigBuilderFrom` cũng tách template trước khi sửa.

Đây chưa phải object bất biến theo nghĩa “không thể sửa”. Caller nhận được struct có map và slice có thể tiếp tục thay đổi chúng. `Build` chỉ đảm bảo kết quả không còn chia sẻ các vùng dữ liệu mà hàm clone đã xử lý với builder/template tại thời điểm đó. Nếu service giữ cấu hình để chạy nền, service cần lấy quyền sở hữu theo hợp đồng rõ ràng—thường là clone ở ranh giới nhận dữ liệu—hoặc quy định caller không được sửa sau khi chuyển giao. Không clone khi một goroutine khác đang sửa map/slice.

## Tách validation của cấu hình khỏi quy tắc domain

Trong luồng khởi tạo trên, Builder có thể phát hiện cấu hình thiếu tên, không có source hay retry không hợp lệ. Đó là điều kiện nội tại của sản phẩm đang dựng. Nhưng Builder không thể tự quyết định caller có quyền dùng `sales/private-ledger` hay tổ chức còn đủ quota ở thời điểm gửi request hay không.

Một luồng hoàn chỉnh có thể đi như sau:

1. Composition root nạp mặc định và template được phép dùng.
2. Builder áp dụng các thay đổi từ request theo chính sách precedence, rồi kiểm tra cấu trúc cơ bản.
3. Nếu `Build` lỗi, `JobService` chưa được gọi và không có record nào được tạo.
4. Nếu `Build` thành công, handler chuyển `JobConfig` sang service/use-case.
5. Service kiểm tra quyền, trạng thái nguồn và quota hiện tại; lỗi domain dừng trước khi lưu hoặc xếp job.
6. Chỉ cấu hình hợp lệ mới được ghi hoặc chuyển cho worker.

Validation có thể tồn tại ở nhiều ranh giới nếu mỗi lần bảo vệ một invariant khác nhau. Đừng lặp cùng một kiểm tra chỉ vì Builder và Service đều có method tên `Validate`. Một bên xác nhận cấu trúc đã dựng được; bên kia xác nhận hành động được phép trong trạng thái nghiệp vụ hiện tại. `JobConfig` vẫn là dữ liệu thuần, không tự truy vấn nguồn hay gọi service.

## Prototype bắt đầu từ một mẫu gần với kết quả cần tạo

Builder hữu ích khi ta cần lắp sản phẩm từ nhiều bước. Prototype giải quyết tình huống khác: có một object mẫu phù hợp, và việc tạo instance mới từ đầu phức tạp hoặc tốn kém. Trong phụ lục, game tạo một thế giới động: đặc tính quái vật cần thay đổi theo cảnh quan và chặng đường của người chơi. Một quái vật dạng chim có thể hợp ở vùng trời mở nhưng không hợp khi nhóm nhân vật đi xuống hang ngầm. Constructor phải biết mọi chi tiết khởi tạo và biến thể sẽ nhanh chóng khó quản lý; sách muốn cả người chơi nâng cao cũng có thể tự tạo quái vật. Trang tiếp theo dùng registry để chọn prototype phù hợp rồi tạo bản sao, nên client không cần biết trước class cụ thể nào được trả về. Sách gợi ý cân nhắc Prototype khi phải tạo nhiều kiểu object trong một hierarchy phức tạp; đôi khi copy một object còn hiệu quả hơn tạo mới. Đổi lại, việc sao chép có thể phức tạp: Java dùng `clone()`, hoặc deserialization khi cần deep copy.

Java có thể dùng `clone()` hoặc serialization trong ví dụ sách. Go không có phép clone tổng quát cho bất kỳ struct nào. Phép gán `dst := src` sao chép giá trị struct, nhưng độ sâu của bản sao phụ thuộc các field. Field số và string được sao chép theo giá trị; array sao chép các giá trị phần tử (nhưng phần tử chứa pointer vẫn trỏ tới object cũ); pointer vẫn trỏ tới cùng object; map vẫn tham chiếu tới cùng dữ liệu; slice value mới vẫn trỏ tới cùng underlying array. Vì vậy, “copy struct” không đồng nghĩa với “copy toàn bộ object graph”.

Khi chuyển Prototype trong sách sang Go, hãy tách **chọn mẫu** khỏi **sao chép mẫu**. Nếu địa hình quyết định loại quái vật, package application có thể tra registry để chọn template phù hợp, gọi hàm clone biết kiểu dữ liệu đó, rồi áp dụng các thay đổi riêng cho lần xuất hiện. Template và kết quả vẫn là dữ liệu thuần; việc tra cứu, sao chép và áp dụng quy tắc nằm ở application/service. Không cần thêm method nghiệp vụ vào model hay dùng reflection để giả vờ có một phép deep copy tổng quát.

~~~text
bối cảnh của encounter
        ↓
registry chọn prototype phù hợp
        ↓
hàm clone theo kiểu dữ liệu tách các field cần sở hữu riêng
        ↓
service áp dụng thay đổi cho encounter này
        ↓
MonsterConfig thuần dữ liệu
~~~

`JobConfigBuilderFrom` ở phần dưới minh họa một nửa khác của ý tưởng: caller đã chọn template và Builder tạo bản cấu hình độc lập theo ownership contract. Nó không có registry để chọn giữa nhiều loại quái vật. Muốn thêm registry chỉ đáng khi hệ thống thật sự phải chọn nhiều mẫu theo context.

`cloneJobConfig` phía trên sao chép map, slice và cả slice lồng trong `Metadata`. Nếu `JobConfig` sau này có `map[string]*Rule`, việc chỉ tạo map mới vẫn để các pointer ở cả hai map trỏ tới cùng `Rule`. Nếu `Rule` chứa slice hay pointer khác, độ sâu cần clone lại đi thêm một tầng. Clone phải theo ownership contract của kiểu dữ liệu cụ thể, không thể chọn “deep copy mọi thứ” một cách mù quáng.

## Truy vết Prototype: thay template mà không sửa bản gốc

Giả sử template của tổ chức có source `sales/orders`, nhãn `region=apac`, metadata cho nhóm on-call và retry mặc định. Ta gọi `NewJobConfigBuilderFrom(template)`, thêm source `inventory/items`, rồi đổi nhãn cho job mới. Builder clone template trước khi sửa; `Build` trả một cấu hình tách riêng.

Nếu chỉ dùng `copied := template`, rồi gán `copied.Labels["region"] = "eu"`, map của template cũng bị đổi. Nếu tạo map mới nhưng giữ `Metadata` bằng phép gán, map ngoài đã tách nhưng các slice ở từng value vẫn có thể dùng chung backing array. Với clone trong ví dụ, thay đổi `Labels`, `Metadata[key][i]`, `SourceIDs` hoặc `Retry.Delays` của bản mới không đụng đến template gốc.

Kết quả đó chỉ áp dụng cho field mà `cloneJobConfig` đã biết. Bổ sung field tham chiếu mới phải đi kèm quyết định ownership và cập nhật hàm clone. Nếu dữ liệu được phép chia sẻ bất biến, giữ chung có thể đúng và tiết kiệm bộ nhớ; nếu caller được sửa độc lập hoặc config là snapshot cho job nền, cần clone vùng mutable. Clone map không đồng bộ hóa truy cập: caller vẫn phải bảo đảm không có concurrent write khi sao chép.

## Khi nào chọn Builder, Prototype, Config hay constructor thường?

| Lựa chọn | Dùng khi | Chi phí hoặc điều cần quyết định |
| --- | --- | --- |
| Constructor thường | Vài tham số bắt buộc, không có nhiều tổ hợp trạng thái | Chữ ký dài hoặc nhiều giá trị zero mơ hồ sẽ nhanh chóng khó gọi |
| Config struct | Có một nhóm tùy chọn nhỏ, caller dễ hiểu ý nghĩa các field | Phải quyết định default, field bỏ trống và field cố ý bằng zero |
| Builder | Nhiều bước có quan hệ, phần tùy chọn tạo ra cấu trúc biến đổi, hoặc muốn bắt đầu từ template rồi sửa | Có thêm state, method và thứ tự gọi; người gọi vẫn cần biết các bước có ý nghĩa gì |
| Prototype | Đã có mẫu tương tự và tạo từ đầu tốn kém/phức tạp; client chọn mẫu mà không cần biết kiểu cụ thể | Clone có thể sai độ sâu, giữ alias ngoài ý muốn hoặc tốn chi phí như tạo mới |
| Functional options | API có một số tùy chọn độc lập, muốn giữ lời gọi mặc định ngắn | Option áp dụng sai thứ tự hoặc cho phép ghi đè mơ hồ; không thay thế quá trình dựng nhiều bước |

Builder và Prototype có thể kết hợp: clone một template rồi dùng Builder áp dụng các phần thay đổi. Nhưng nếu chỉ có vài field đơn giản, một hàm tạo hoặc Config struct rõ ràng thường dễ đọc hơn. Pattern là lựa chọn khi nó giúp kiểm soát quá trình hoặc quyền sở hữu dữ liệu, không phải một yêu cầu để mọi cấu hình trông “enterprise”.

## Tự kiểm tra: copy config chứa map có tạo bản độc lập không?

Không. `copied := config` sao chép struct value, nhưng field map trong bản sao vẫn tham chiếu cùng dữ liệu với map gốc. Slice cũng là một giá trị descriptor trỏ tới underlying array; sửa một phần tử có thể nhìn thấy từ bản kia. Với map chứa slice, copy map thủ công mới tách các bucket/entry ở ngoài nhưng vẫn phải clone từng slice value. Với pointer hoặc object lồng nhiều tầng, cần tiếp tục theo chính sách ownership. Nếu snapshot phải độc lập, clone từng vùng mutable cần tách; nếu chia sẻ dữ liệu bất biến là chủ ý, ghi rõ điều đó.

## Đọc tiếp

- [Cấu tạo object và lựa chọn constructor](/vi/notes/go/factories-and-resource-construction/)
- [Bridge và hai chiều thay đổi độc lập](/vi/notes/go/bridge-and-implementation-variation/)
- [Struct trong Go](/vi/notes/go/structs/)
- [Slice trong Go](/vi/notes/go/slices/)
- [Map trong Go](/vi/notes/go/maps/)

### Nguồn

- *Head First Design Patterns, Second Edition*, Phụ lục: “Builder”, PDF tr. 638–639, và “Prototype”, PDF tr. 650–651.
- [Go language specification](https://go.dev/ref/spec): phép gán struct/array sao chép field/phần tử theo giá trị, nhưng không clone đệ quy object được trỏ tới; slice giữ length/capacity và tham chiếu underlying array; map/channel chứa tham chiếu tới cấu trúc dữ liệu; built-in `copy` sao chép các phần tử slice theo độ dài đích/nguồn. Trang đặc tả ghi phiên bản ngôn ngữ Go 1.27 tại ngày 27/11/2026.
- [Go release history](https://go.dev/doc/devel/release): Go 1.27.4, phát hành ngày 10/11/2026, là bản ổn định hiện hành khi rà soát ngày 27/11/2026.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments): xử lý hoặc trả lỗi một cách tường minh.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html): ưu tiên rõ ràng, đơn giản và tránh những tầng abstraction không cần thiết; đây là hướng dẫn phong cách, không phải quy tắc ngôn ngữ.

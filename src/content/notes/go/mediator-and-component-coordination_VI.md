---
title: "Mediator và nơi điều phối thành phần"
category: "Go"
tags: ["golang", "design-patterns", "mediator", "coordination", "resource-lifecycle"]
description: "Theo một job chờ capacity để hiểu coordinator sở hữu thứ tự và vòng đời ra sao, xử lý lỗi thế nào và khi nào trung tâm điều phối thành bottleneck."
updated: 2026-11-27
translationKey: "go/mediator-and-component-coordination"
---

Một worker muốn chạy job nhưng tenant đó đã dùng hết số slot được cấp. Worker cần chờ capacity; thành phần quản lý slot lại không nên biết cách tạo báo cáo hay import dữ liệu. Nếu hai thành phần gọi nhau trực tiếp, mỗi bên phải biết thêm về phần còn lại. Khi thêm timeout, retry hoặc loại worker mới, những luật phối hợp ấy dễ rải ra nhiều nơi.

Mediator gom phần giao tiếp và điều phối liên quan vào một nơi. Nơi đó quyết định gọi thành phần nào trước và xử lý kết quả nào tiếp theo; từng thành phần vẫn tự sở hữu việc chuyên môn của mình. Bài này theo một job qua capacity gate và worker, từ lúc phải chờ đến lúc trả slot, rồi xem lỗi, hủy và tải lớn làm thay đổi vòng đời ra sao.

Bạn nên biết [hàm](/vi/notes/go/functions/), [interface](/vi/notes/go/interfaces/), [context](/vi/notes/go/context/) và [xử lý lỗi](/vi/notes/go/errors/). Ví dụ đặt trong use case/application service: `Job` chỉ chứa dữ liệu; điều phối nằm trong `Coordinator`, còn giới hạn slot thuộc `CapacityGate` và công việc thuộc `JobWorker`.

## Khi mỗi thành phần biết quá nhiều về thành phần khác

*Head First Design Patterns* kể về ngôi nhà tự động của Bob. Khi Bob ngừng bấm nút báo thức, đồng hồ báo thức ra lệnh cho máy pha cà phê bắt đầu. Các khách hàng sau đó muốn thêm quy tắc: cuối tuần không pha cà phê, tắt vòi phun trước giờ tắm, hoặc đặt báo thức sớm vào ngày đổ rác.

Trang 646 cho thấy mỗi thiết bị dần biết cách gọi hoặc kiểm tra thiết bị khác. `Alarm.onEvent` kiểm tra lịch và vòi phun rồi khởi động cà phê; `Calendar.onEvent` có thể gọi cả vòi phun, cà phê lẫn báo thức; `Sprinkler.onEvent` lại hỏi lịch, giờ tắm, nhiệt độ và thời tiết. Khi có thêm quy tắc, ta phải tìm xem luật đang nằm ở object nào và các object liên hệ với nhau ra sao. Một thay đổi có thể buộc sửa nhiều nơi, và thiết bị khó tái sử dụng ngoài ngôi nhà có cùng các phụ thuộc ngầm đó.

Đặt một **Mediator** ở giữa thay đổi hướng trao đổi. Thiết bị báo cho Mediator khi state của nó đổi và phản hồi yêu cầu từ Mediator; chúng không tự giữ danh sách các thiết bị khác để gọi trực tiếp. Mediator tập trung phần luật phối hợp. Khi cần thêm luật cho thiết bị cũ hoặc thêm một thiết bị mới, phần logic phối hợp liên quan được đặt ở Mediator thay vì rải sang các thiết bị còn lại. Theo trang 647, cách này có thể giảm số kiểu thông điệp, giúp object được điều phối dễ dùng lại và dễ bảo trì hơn. Sách cũng nêu giao diện đồ họa là một nơi Mediator thường được dùng: nhiều component giao diện cần phản ứng với thay đổi của nhau.

Đổi lại, Mediator có thể trở thành object quá phức tạp nếu mọi quy tắc đều đổ vào đó. Sách có chủ ý tập trung control logic, nhưng điều đó không có nghĩa Mediator nên sở hữu cả dữ liệu, hạn mức, validation, quyền, retry và logic nghiệp vụ của từng thành phần. Muốn dùng pattern an toàn, trước hết phải vẽ ranh giới: Mediator điều phối mối quan hệ nào, còn từng component giữ trách nhiệm nào?

## Đặt một coordinator giữa worker và capacity gate

Giả sử hệ thống tạo báo cáo theo tenant. `JobWorker` biết cách chạy một job. `CapacityGate` theo dõi số slot đang dùng theo tenant và cấp một slot khi còn chỗ. Nếu đã đủ tải, gate chờ cho tới khi slot được trả hoặc context bị hủy. Không component nào cần gọi component kia: coordinator gọi gate, rồi chỉ sau khi được cấp slot mới gọi worker.

```mermaid
sequenceDiagram
    participant C as Coordinator (use case)
    participant G as CapacityGate
    participant W as JobWorker
    C->>G: Acquire(ctx, tenant)
    Note over C,G: Nếu đủ tải, gate chờ slot hoặc hủy context
    G-->>C: release(), nil
    C->>W: Run(ctx, job)
    W-->>C: nil hoặc error
    Note over C,G: Khi Run kết thúc, Coordinator gọi release()
```

Mũi tên thể hiện thứ tự lời gọi, không phải một transaction. Gate sở hữu bộ đếm slot và quy tắc cấp phát; worker sở hữu cách xử lý job; coordinator sở hữu thứ tự Acquire → Run → Release. Nếu từng trách nhiệm được đặt đúng chỗ, việc thay thuật toán quota không buộc worker hiểu quota, còn đổi renderer không buộc gate biết định dạng báo cáo.

Sách minh họa thiết bị báo thay đổi state cho Mediator rồi phản hồi yêu cầu; đó là mô hình trao đổi của ví dụ ngôi nhà. Code Go ở đây là một adaptation gọi hàm đồng bộ từ use case qua interface, không dựng event bus hay gửi message bất đồng bộ. Điều được giữ lại là quyền điều phối nằm giữa các component và chúng không cần biết trực tiếp về nhau.

## Theo một job đang phải chờ

Giả sử tenant `north` có giới hạn hai job chạy cùng lúc. Hai job khác đang giữ đủ hai slot. Hàng đợi đã nhận job hợp lệ `report-42`; việc xác thực quyền cấu hình và kiểm tra dữ liệu job diễn ra trước khi gọi coordinator.

| Bước | Trạng thái | Thành phần đang làm gì? |
| --- | --- | --- |
| 1 | Gate có 2/2 slot đang dùng | Coordinator gọi `Acquire(ctx, "north")`; gate chưa cấp permit. |
| 2 | Job chưa chạy | Gate chờ slot hoặc tín hiệu hủy từ `ctx`; worker chưa được gọi. |
| 3 | Một job trước đó hoàn tất | Gate trả một permit cùng hàm `release`; coordinator chưa chạy worker nếu context đã bị hủy. |
| 4 | Context còn hiệu lực | Coordinator gọi `JobWorker.Run(ctx, report-42)`. |
| 5 | Worker trả kết quả | Hàm `defer release()` trả slot trước khi `Run` của coordinator kết thúc. |

Hàm `Acquire` trong ví dụ có một hợp đồng cụ thể: nếu trả lỗi thì chưa cấp slot; nếu thành công thì luôn trả hàm `release` khác nil, để coordinator gọi đúng một lần. Đây là một capacity gate cục bộ trong process, nên thao tác trả slot là đồng bộ và không trả lỗi. Một implementation thật phải giữ bộ đếm đúng khi nhiều goroutine cùng xin/nhả slot; nó cũng cần định nghĩa rõ cách xử lý context bị hủy lúc đang chờ. Ví dụ không hứa FIFO hay fairness vì hợp đồng gate chưa định nghĩa chúng.

Struct `Job` chỉ chứa `ID` và `TenantID`; nó không tự kiểm tra quyền hay thay đổi trạng thái. Constructor lắp hai dependency vào coordinator. Luồng kiểm tra đầu vào và quyền vẫn ở use case/handler thích hợp; phần dưới chỉ minh họa trách nhiệm điều phối.

~~~go
package jobs

import (
	"context"
	"errors"
	"fmt"
)

// Job carries identifiers needed by the coordinator and worker.
type Job struct {
	ID       string
	TenantID string
}

// CapacityGate owns capacity accounting and waits for a tenant slot.
// A successful Acquire returns a non-nil release function; an error means
// that no slot was acquired.
type CapacityGate interface {
	Acquire(ctx context.Context, tenantID string) (release func(), err error)
}

// JobWorker owns the actual work performed for a job.
type JobWorker interface {
	Run(ctx context.Context, job Job) error
}

// Coordinator owns the order and lifetime of capacity-gated job execution.
type Coordinator struct {
	capacity CapacityGate
	worker   JobWorker
}

// NewCoordinator wires the two components used by a job workflow.
func NewCoordinator(capacity CapacityGate, worker JobWorker) (Coordinator, error) {
	if capacity == nil || worker == nil {
		return Coordinator{}, errors.New("coordinator dependencies are required")
	}
	return Coordinator{capacity: capacity, worker: worker}, nil
}

// Run waits for capacity, runs one job, and returns the acquired slot.
func (c Coordinator) Run(ctx context.Context, job Job) error {
	if ctx == nil {
		return errors.New("context is required")
	}

	release, err := c.capacity.Acquire(ctx, job.TenantID)
	if err != nil {
		return fmt.Errorf("wait for capacity for job %q: %w", job.ID, err)
	}
	defer release()

	if err := ctx.Err(); err != nil {
		return fmt.Errorf("job %q canceled before worker start: %w", job.ID, err)
	}
	if err := c.worker.Run(ctx, job); err != nil {
		return fmt.Errorf("run job %q: %w", job.ID, err)
	}
	return nil
}
~~~

Hai component được truyền qua interface do luồng sử dụng cần, còn `Job`, `Coordinator` và thứ tự lời gọi không buộc package khai báo interface phải import implementation cụ thể. Coordinator không lưu bộ đếm slot và cũng không có method trên `Job` để thực thi rule. Khi compile/test một ứng dụng thật, dependency wiring phải cung cấp implementation hợp lệ; interface chứa một typed-nil value vẫn không bằng `nil`, nên không nên truyền typed nil qua constructor.

## Lỗi và hủy context đi qua đúng vòng đời

Nếu gate hết slot lâu đến mức request bị hủy, gate phải nhận `ctx` và trả lỗi hủy hoặc deadline; coordinator không gọi worker vì chưa có slot. Nếu gate cấp slot nhưng context đã bị hủy ngay sau đó, lần gọi `ctx.Err()` kiểm tra trước khi bắt đầu công việc và `defer` vẫn trả slot. Đây là một ranh giới kiểm tra tốt nhất, không phải khóa nguyên tử giữa cancellation và `Run`: context có thể bị hủy ngay sau lần kiểm tra. Vì thế worker cũng nhận cùng `ctx` và phải tự tôn trọng hủy trong suốt thao tác của nó.

Nếu worker trả lỗi, coordinator bọc lỗi bằng `%w` rồi trả ra. Hàm release đã được defer nên slot được trả ngay cả khi worker kết thúc bằng lỗi; caller vẫn có thể dùng `errors.Is` để nhận diện lỗi gốc. Việc trả slot không hoàn tác side effect worker đã thực hiện và coordinator không tự retry. Nếu worker panic trong lúc Go đang unwinding stack, deferred release vẫn chạy rồi panic tiếp tục; code này không recover panic. Gate phải bảo đảm release không panic và chỉ được gọi một lần theo hợp đồng.

Khi worker đã bắt đầu rồi context mới bị hủy, cancellation chỉ gửi tín hiệu yêu cầu dừng. Worker có thể đã ghi dữ liệu hoặc tạo file; hệ thống cần biết thao tác đó có thể hủy an toàn, cần idempotency khi thử lại, hay phải báo kết quả chưa rõ. Mediator không tạo transaction, không đảo side effect và không biến một lần gọi thành “exactly once”.

## Coordinator không tự động là một bottleneck

`Coordinator.Run` trong ví dụ không giữ lock và không có state dùng chung thay đổi theo job. Vì vậy nhiều lời gọi có thể cùng chờ gate hoặc cùng chạy worker; bản thân việc gọi qua một Mediator không buộc mọi job phải nối hàng. Khả năng chạy đồng thời phụ thuộc vào `CapacityGate` và `JobWorker`: implementation của chúng phải an toàn khi nhiều goroutine cùng gọi. Nếu coordinator được đổi thành một goroutine duy nhất, hoặc giữ global mutex trong lúc worker chạy, lúc đó nó mới tuần tự hóa luồng và có thể thành bottleneck.

Ngay cả khi không tuần tự hóa, mediator vẫn có chi phí thiết kế. Mỗi quy tắc giao nhau mới có thể làm method trung tâm dài hơn, biết nhiều chi tiết component hơn và khó rà soát hơn. Hạn mức theo tenant thuộc `CapacityGate`; xử lý báo cáo thuộc worker; quyền cấu hình và validation dữ liệu thuộc boundary của use case; coordinator chỉ quyết định thứ tự cùng cách thoát khi acquire/run thất bại.

Số goroutine đang đợi cũng là một tài nguyên. Nếu ingress tạo một goroutine cho mỗi job rồi để tất cả chờ gate vô hạn, gate có thể giữ bộ đếm chính xác nhưng service vẫn tốn bộ nhớ và khó shutdown. Hàng đợi phía trước cần giới hạn độ dài và có backpressure hoặc reject khi đầy; gate cần hỗ trợ context/deadline. Fairness chỉ có thể được hứa nếu thuật toán gate thật sự bảo đảm nó.

Ví dụ giả định slot nằm trong cùng process. Nếu gate trả lease của một dịch vụ từ xa, process có thể chết trước khi `defer release()` chạy. Khi đó cần lease có TTL/renewal, cách thu hồi hoặc đối soát, xử lý duplicate và quy tắc retry. Một closure cục bộ không đại diện cho một lease phân tán an toàn. Nếu hệ thống có nhiều workflow khác nhau, tách coordinator theo ranh giới nghiệp vụ thay vì biến một object thành chỗ chứa mọi luật.

### Tự kiểm tra

Một nhóm thêm ba điều kiện mới vào `Coordinator.Run`: tenant được phép dùng loại báo cáo nào, ngôn ngữ nào được phép chọn, và số dòng tối đa của báo cáo. Nên để cả ba điều kiện ở coordinator không? Hãy phân biệt điều kiện nào cần orchestration và component nào có thể sở hữu rule đó.

**Gợi ý trả lời:** Không nên gom chỉ vì coordinator đang có mặt. Quyền dùng báo cáo thuộc authorization/use case; giới hạn dòng và render thuộc worker hoặc service báo cáo; coordinator chỉ điều phối lấy slot rồi chạy worker. Nếu lựa chọn loại báo cáo quyết định cần dùng worker hoặc resource nào, coordinator có thể chọn component theo một policy rõ ràng, nhưng chính sách quyền và chi tiết giới hạn vẫn nên được kiểm tra bởi component sở hữu chúng. Nếu mọi điều kiện giao nhau tiếp tục được thêm vào một method, đó là dấu hiệu Mediator đang nhận quá nhiều trách nhiệm.

## Chọn Mediator khi quan hệ trao đổi là phần khó hiểu

Mediator hữu ích khi nhiều component phải phối hợp và nếu chúng giữ tham chiếu/call lẫn nhau thì quan hệ trở thành mạng phụ thuộc khó thay đổi. Nó đưa luồng điều phối về một ranh giới có thể quan sát và để từng component tập trung vào việc mình làm. Cách này đặc biệt hữu ích cho các component giao diện có nhiều phản ứng qua lại, như ví dụ sách nêu.

Nếu chỉ có một lời gọi tuần tự đơn giản giữa hai function, thêm một interface và coordinator riêng có thể làm code vòng vèo hơn. Khi dùng Mediator, hãy viết rõ nó sở hữu trình tự/lifecycle nào; nơi nào giữ dữ liệu mutable; component nào quyết định rule của mình; và điều gì xảy ra lúc chờ, hủy hoặc thất bại. So với [Chain of Responsibility](/vi/notes/go/chain-of-responsibility-and-request-policy/), chain cho các handler lần lượt cơ hội xử lý một request; Mediator phối hợp các component liên quan theo một workflow và không mặc định có khái niệm “handler đầu tiên nhận request”.

Để đặt coordinator đúng package trong hệ thống Go, xem [Ports and Adapters](/vi/notes/go/architecture-ports-adapters-and-data-boundaries/). Bài tiếp theo: [Memento và snapshot trạng thái](/vi/notes/go/memento-and-state-snapshots/).

## Nguồn

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns”, Mediator, PDF pp.646–647.
- [Go context package](https://pkg.go.dev/context) — deadline, cancellation và truyền context dọc theo call chain.
- [Go language specification](https://go.dev/ref/spec#Defer_statements) — thời điểm deferred call chạy khi function return hoặc panic unwinds.
- [fmt.Errorf](https://pkg.go.dev/fmt#Errorf) — `%w` giữ lỗi gốc trong error chain.
- [Go Code Review Comments](https://go.dev/wiki/CodeReviewComments) và [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — hướng dẫn truyền context, clarity và simplicity.

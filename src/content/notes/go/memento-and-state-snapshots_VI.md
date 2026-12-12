---
title: "Memento và snapshot có phạm vi"
category: "Go"
tags: ["golang", "design-patterns", "memento", "snapshots", "state"]
description: "Theo một lần lưu rồi khôi phục cấu hình để hiểu Memento giữ kín state ra sao, vì sao phải copy đúng độ sâu và điều gì vẫn không thể undo."
updated: 2026-11-27
translationKey: "go/memento-and-state-snapshots"
---

Một người quản trị sửa cấu hình thông báo, lưu lại rồi phát hiện bản sửa mới gửi email đến nhầm nhóm. Ta có thể khôi phục cấu hình trước đó để sửa tiếp. Nhưng thao tác đó có thu hồi được email đã gửi không? Câu trả lời nằm ở phạm vi state đã chụp: bản chụp cấu hình có thể đưa cấu hình về giá trị cũ; nó không quay ngược hộp thư hay toàn bộ hệ thống.

**Memento** là cách lưu state quan trọng của một object để sau này khôi phục object về state đó, đồng thời giữ phần state bên trong khỏi người đang cất bản chụp. Bài này đi từ ví dụ game trong sách đến một `SettingsEditor` bằng Go, rồi phân biệt bản chụp trong bộ nhớ với snapshot bền vững và side effect bên ngoài.

Bạn nên biết [struct](/vi/notes/go/structs/), [slice](/vi/notes/go/slices/) và [xử lý lỗi](/vi/notes/go/errors/). Trong ví dụ, `Settings` chỉ giữ dữ liệu; việc kiểm tra, lưu và khôi phục nằm trong service `SettingsEditor`.

## Khôi phục state giải quyết vấn đề nào?

Trong ví dụ ở trang 648, người chơi đã tiến xa trong một game nhập vai. Nếu nhân vật rơi vào tình huống kết thúc game, người chơi muốn dùng lệnh “save progress” để trở lại cấp độ cuối đã hoàn thành. Bản lưu hữu ích vì nó giữ lại phần state quan trọng của nhân vật ở một thời điểm trước đó.

Một cấu hình cũng có thể cần điểm khôi phục. Giả sử hệ thống đang có cấu hình hợp lệ, người vận hành lưu một bản chụp trước khi chỉnh sửa. Một thay đổi sai nhưng vẫn hợp lệ có thể ghi đè địa chỉ nhận thông báo. Nếu ta giữ một bản state trước đó, service có thể phục hồi cấu hình mà không bắt từng chỗ dùng cấu hình phải tự giữ một bản sao riêng.

Khôi phục chỉ có nghĩa khi ta trả lời được hai câu hỏi: **object nào sở hữu state cần phục hồi**, và **bản chụp bao gồm chính xác phần nào**? Nếu câu trả lời chỉ là “chụp cả hệ thống”, ta có thể vô tình trộn cấu hình trong bộ nhớ với database, email đã gửi, file đã ghi và các kết nối đang chạy.

## Memento giữ state kín với bên đang cất nó

Trang 649 nêu hai mục tiêu: lưu state quan trọng của object chính và giữ tính đóng gói của object đó. Sách đề xuất tách state được lưu khỏi object chính để mỗi phần giữ một trách nhiệm tập trung hơn; object riêng này là Memento.

Có thể hình dung ba vai trò:

| Vai trò | Trách nhiệm |
| --- | --- |
| Originator, object sở hữu state | Biết state nào cần lưu và cách khôi phục nó. |
| Memento, bản chụp | Giữ state tại thời điểm được tạo. |
| `Client` hoặc caretaker | Yêu cầu lưu, cất bản chụp và đưa lại khi cần khôi phục. |

Trong hình của sách, `Client` gọi `getCurrentState()` trên `MasterGameObject`, cất kết quả dưới dạng `Object`, rồi đưa lại cho `restoreState(savedState)` khi cần. Client không đọc trường `savedGameState` trong `GameMemento`. Bên gọi có thể cất snapshot mà không cần biết mỗi trường của nhân vật được lưu thế nào.

Thiết kế tách state đã lưu thành một object riêng, nhưng object sở hữu state vẫn quyết định phần nào được chụp và cách khôi phục. Nó không phải để lộ các trường mutable cho client tùy ý sửa, còn client không phải tự hiểu cấu trúc bên trong. Sách nêu việc giữ bản chụp bên ngoài object chính có thể cải thiện cohesion, giữ encapsulation và cung cấp một cách khôi phục dễ triển khai.

Đổi lại, tạo và khôi phục snapshot có thể tốn thời gian. Nếu snapshot chứa nhiều dữ liệu hoặc ta giữ nhiều mốc, chi phí copy, bộ nhớ và lưu trữ tăng theo. Sách nhắc Java Serialization cho hệ thống Java; khi chuyển ý tưởng sang Go, ta vẫn phải chọn định dạng và hợp đồng lưu trữ cụ thể. Một giá trị Memento trong bộ nhớ không tự trở thành bản lưu dùng được sau khi process khởi động lại.

## Tạo snapshot có bản sao độc lập trong Go

Trong Go, gán một struct chứa slice hoặc map sẽ chép các giá trị tham chiếu đó, không chép tự động dữ liệu chúng trỏ tới. Nếu snapshot và cấu hình hiện tại dùng chung backing array của slice hoặc cùng map, lần sửa sau khi “lưu” vẫn có thể làm hỏng chính bản chụp. Vì vậy độ sâu copy phải theo cấu trúc state thực tế.

Ví dụ dưới đây giữ cấu hình nhận email. `Settings` là dữ liệu thuần. `SettingsEditor` là service sở hữu state và các thao tác. `Snapshot` có trường không export nên package gọi có thể cất và đưa lại giá trị này, nhưng không đọc hay sửa trực tiếp state bên trong.

~~~mermaid
sequenceDiagram
    participant Client
    participant Editor as SettingsEditor
    Client->>Editor: Save()
    Editor-->>Client: Snapshot giữ kín state
    Note over Client: Cất snapshot trước khi sửa
    Client->>Editor: Apply cấu hình mới
    Client->>Editor: Restore(snapshot)
    Editor->>Editor: Kiểm tra phiên bản và state
    Editor-->>Client: Khôi phục bản sao độc lập
~~~

`Save` tạo bản sao; `Restore` lại copy snapshot vào state đang dùng. Hai lần copy tách biệt có chủ ý: sau khi lưu, thay đổi cấu hình hiện tại không sửa snapshot; sau khi khôi phục, chỉnh sửa mới không làm thay đổi snapshot mà client còn giữ.

~~~go
package settings

import (
	"errors"
	"fmt"
	"time"
)

const snapshotFormatVersion uint16 = 1

// Settings contains the values used to configure report notifications.
type Settings struct {
	Timeout    time.Duration
	Recipients []string
	Labels     map[string]string
}

// Snapshot is an opaque saved state that callers can keep and return.
type Snapshot struct {
	formatVersion uint16
	state         Settings
}

// SettingsEditor owns editable settings and their save/restore behavior.
type SettingsEditor struct {
	current Settings
}

// NewSettingsEditor validates and copies the initial settings.
func NewSettingsEditor(initial Settings) (*SettingsEditor, error) {
	if err := validateSettings(initial); err != nil {
		return nil, err
	}
	return &SettingsEditor{current: cloneSettings(initial)}, nil
}

// Apply validates a candidate and stores an independent copy.
func (e *SettingsEditor) Apply(next Settings) error {
	if err := validateSettings(next); err != nil {
		return err
	}
	e.current = cloneSettings(next)
	return nil
}

// Save captures the settings without exposing their mutable collections.
func (e *SettingsEditor) Save() Snapshot {
	return Snapshot{
		formatVersion: snapshotFormatVersion,
		state:         cloneSettings(e.current),
	}
}

// Restore validates and copies a snapshot into the current settings.
func (e *SettingsEditor) Restore(saved Snapshot) error {
	if saved.formatVersion != snapshotFormatVersion {
		return fmt.Errorf("unsupported settings snapshot version %d", saved.formatVersion)
	}
	if err := validateSettings(saved.state); err != nil {
		return fmt.Errorf("restore settings snapshot: %w", err)
	}
	e.current = cloneSettings(saved.state)
	return nil
}

// Current returns a copy so callers cannot mutate the editor through a slice or map.
func (e *SettingsEditor) Current() Settings {
	return cloneSettings(e.current)
}

func validateSettings(s Settings) error {
	if s.Timeout <= 0 {
		return errors.New("timeout must be positive")
	}
	if len(s.Recipients) == 0 {
		return errors.New("at least one recipient is required")
	}
	return nil
}

func cloneSettings(s Settings) Settings {
	if s.Recipients != nil {
		recipients := make([]string, len(s.Recipients))
		copy(recipients, s.Recipients)
		s.Recipients = recipients
	}
	if s.Labels != nil {
		labels := make(map[string]string, len(s.Labels))
		for key, value := range s.Labels {
			labels[key] = value
		}
		s.Labels = labels
	}
	return s
}
~~~

`cloneSettings` copy cả slice `Recipients` lẫn map `Labels`; gán struct `Settings` đơn thuần chưa đủ để tách hai collection đó. Nếu sau này một phần tử chứa pointer, map lồng hoặc slice lồng, hàm copy phải tiếp tục đến những dữ liệu mutable cần độc lập. Không có một thao tác “deep copy” tự động đúng cho mọi kiểu: ta phải định nghĩa snapshot cần giữ gì và clone đến đâu.

Các trường trong `Snapshot` không export giữ dữ liệu kín với package bên ngoài; chúng không biến snapshot thành ranh giới bảo mật. Code trong chính package vẫn có thể đọc hoặc sửa chúng, và người có snapshot vẫn có thể yêu cầu service khôi phục nó. Vì thế authorization phải được kiểm tra ở use case; nếu snapshot thuộc từng tenant, service cần xác minh đúng chủ sở hữu.

## Theo một cấu hình sai từ lúc lưu đến lúc khôi phục

Giả sử cấu hình ban đầu gửi báo cáo đến `ops@example.test`, chờ tối đa 5 giây và có nhãn môi trường `prod`. Người vận hành lưu snapshot rồi cập nhật cấu hình. Một lỗi ở màn hình khiến ứng dụng chấp nhận một giá trị hợp lệ về mặt định dạng nhưng sai người nhận. Hệ thống đã gửi email báo cáo trước khi người vận hành phát hiện lỗi.

| Thời điểm | Recipient trong `Settings` | Timeout | Side effect |
| --- | --- | --- | --- |
| Trước khi lưu | `ops@example.test` | 5 giây | Chưa gửi email từ lần chỉnh sửa này. |
| `Snapshot` được tạo | `ops@example.test` | 5 giây | `Snapshot` giữ bản sao state cấu hình. |
| Sau bản sửa lỗi | `billing@example.test` | 45 giây | Một email đã được gửi đến địa chỉ sai. |
| Sau `Restore` | `ops@example.test` | 5 giây | Cấu hình cũ trở lại; email vẫn đã được gửi. |

Kết quả khôi phục là cấu hình trong `SettingsEditor` quay về snapshot, không phải toàn bộ hệ thống quay về thời điểm trước đó. Email đã rời service để tới hệ thống nhận thư; thay đổi map hoặc slice trong process không thu hồi được nó. Nếu nghiệp vụ cần sửa hậu quả, ứng dụng phải tạo một hành động mới, chẳng hạn gửi email đính chính. Nếu side effect là thanh toán, hành động bù có thể là refund; refund là giao dịch mới, không xóa sự kiện thanh toán đã xảy ra.

Điều này cũng giải thích vì sao code tách `SettingsEditor` khỏi thành phần gửi email. `Snapshot` chỉ chứa state được khai báo trong `Settings`. Muốn undo side effect, hệ thống phải biết side effect nào đã xảy ra, có thể bù bằng hành động nào, và xử lý ra sao nếu kết quả bên ngoài chưa rõ.

## Phiên bản và độ cũ là hai vấn đề khác nhau

Trường `formatVersion` trong ví dụ nói về **cấu trúc snapshot**, không phải số lần người dùng sửa cấu hình. Trong phiên bản này, nó giúp `Restore` từ chối một `Snapshot` có zero value; code chưa có migrator và cũng chưa xử lý snapshot sống qua nhiều phiên bản chương trình. Nếu snapshot phải sống qua lần deploy, ta cần quyết định rõ: migrate phiên bản cũ sang schema mới hay từ chối khôi phục với lỗi có thể xử lý.

`Snapshot` ở trên cố ý có trường không export để giữ state kín trong package. Vì vậy nó là hợp đồng trong bộ nhớ, không phải wire format. Nếu cần ghi ra đĩa hoặc gửi qua API, hãy tạo một cấu trúc lưu trữ có version, validate dữ liệu khi đọc, rồi chuyển từ format đó sang `Settings`. Đừng đổi tên hoặc thêm field rồi giả định các bản lưu cũ vẫn có cùng ý nghĩa.

`formatVersion` cũng không cho biết snapshot còn mới hay không. Nếu một người khác đã lưu cấu hình mới sau khi bản chụp được tạo, khôi phục snapshot cũ có thể ghi đè thay đổi hợp lệ ấy. Với nhiều editor hoặc cập nhật đồng thời, cần thêm revision/expected-version để phát hiện xung đột và bảo vệ thao tác đọc–khôi phục bằng cơ chế đồng bộ thích hợp. Ví dụ trên minh họa một editor dùng tuần tự; nó không tự an toàn khi nhiều goroutine cùng gọi.

Copy toàn bộ cấu hình mất thời gian tỷ lệ với số trường và phần tử cần sao chép; giữ nhiều snapshot làm tăng bộ nhớ tương ứng. Với vài thiết lập nhỏ, chi phí này có thể chấp nhận được. Với state lớn, ta có thể giới hạn số mốc, lưu delta hoặc dùng kho phiên bản chuyên biệt, nhưng mỗi lựa chọn lại cần quy tắc khôi phục và retention rõ ràng. `Snapshot` trong bộ nhớ cũng mất khi process chết; nó không thay cho backup hay recovery bền vững.

## Chọn đúng phạm vi của Memento

Memento phù hợp khi người dùng cần quay lại một số state trước đó và object sở hữu state có thể tạo, kiểm tra rồi khôi phục bản chụp mà không lộ các trường mutable. Caretaker giữ bản chụp; nó không cần tự viết lại từng trường của object.

Trước khi thêm `Save`/`Restore`, hãy quyết định state nào được chụp, collection nào cần copy sâu, ai được yêu cầu khôi phục, snapshot cũ có còn hợp lệ với rule mới không và side effect nào nằm ngoài phạm vi. Khi cần phục hồi sau mất process hoặc hỏng ổ đĩa, cần một bản lưu bền vững có schema và quy trình đọc/khôi phục. Khi cần “undo” thanh toán hay email, cần hành động bù hoặc một quy trình nghiệp vụ khác; Memento đơn lẻ không đảo ngược chúng.

Trong bài này, `Settings` chỉ chứa dữ liệu; kiểm tra và chuyển state nằm ở service. Đó cũng là ranh giới giúp snapshot không biến thành nơi giấu business logic. So với [Prototype](/vi/notes/go/builder-and-prototype-data-construction/), cả hai đều tạo giá trị từ state hiện có, nhưng Prototype dùng bản sao để khởi tạo một object mới, còn Memento giữ một mốc để đưa object sở hữu về state đã lưu.

Bài tiếp theo trong phần Appendix là [Visitor và thêm phép xử lý cấu trúc](/vi/notes/go/visitor-and-operation-extensibility/), nơi ta sẽ so sánh việc thêm một loại node với việc thêm một phép xử lý.

### Tự kiểm tra

Một snapshot cấu hình được tạo trước khi service gửi hóa đơn qua email. Sau đó ứng dụng khôi phục snapshot. Email có tự biến mất khỏi hộp thư người nhận không? Nếu hóa đơn là khoản thanh toán đã được cổng thanh toán chấp nhận, thao tác nào mới có thể bù lại?

**Gợi ý trả lời:** Không. `Snapshot` chỉ chứa state cấu hình đã chụp; nó không thu hồi email. Khôi phục cấu hình chỉ thay state trong phạm vi object/service sở hữu nó. Với khoản thanh toán, hệ thống cần một thao tác bù như refund nếu quy tắc nghiệp vụ cho phép; đó là một giao dịch mới cần được ghi nhận, không phải khôi phục ký ức trong bộ nhớ.

## Nguồn

- *Head First Design Patterns*, 2nd Edition, Appendix “Leftover Patterns”, Memento, PDF pp.648–649 (số trang in 610–611): mục tiêu, ví dụ game, sơ đồ `Client`/Memento/object, lợi ích và giới hạn.
- [Go language specification — assignment và slice types](https://go.dev/ref/spec#Assignment_statements) — phép gán chép giá trị; slice có thể tiếp tục chia sẻ array nền.
- [Go Code Review Comments — Copying](https://go.dev/wiki/CodeReviewComments#copying) — cảnh báo aliasing khi copy struct chứa slice.
- [Google Go Style Guide](https://google.github.io/styleguide/go/guide.html) — ưu tiên clarity, simplicity và maintainability trong cách trình bày code.
- [encoding/json](https://pkg.go.dev/encoding/json) — JSON mặc định mã hóa các field export của struct; vì state của `Snapshot` không export, hãy định nghĩa một wire DTO có version riêng nếu cần lưu qua lần khởi động lại.

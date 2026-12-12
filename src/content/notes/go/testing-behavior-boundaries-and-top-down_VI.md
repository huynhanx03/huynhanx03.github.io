---
title: "Kiểm thử hành vi: chọn đúng tầng và bằng chứng"
category: "Go"
tags: ["golang", "testing", "unit-tests", "test-driven-development", "quality"]
description: "Theo một use case đặt hàng qua lúc giữ hàng, thanh toán và xử lý lỗi để chọn đúng tầng kiểm thử, viết assertion có ý nghĩa, và hiểu giới hạn của race detector, coverage hay benchmark."
updated: 2026-11-27
translationKey: "go/testing-behavior-boundaries-and-top-down"
---

Một khách đặt hai chiếc áo. Kho chỉ còn một chiếc. Hệ thống phải từ chối đơn và tuyệt đối không thu tiền. Nếu ta thay cách lưu kho từ một map trong bộ nhớ sang database, quy tắc đó vẫn phải đúng. Một bài test tốt ghi lại lời hứa ấy để lần thay đổi sau có thể phát hiện khi hành vi bị phá vỡ.

Điểm khó không nằm ở số lượng test. Ta cần đặt test ở đúng ranh giới, chọn kết quả có ý nghĩa với người gọi, và biết bằng chứng đó nói được đến đâu. Bài này theo một use case đặt hàng qua các nhánh hết hàng, thanh toán bị từ chối và thanh toán thành công; sau đó mở rộng sang các công cụ kiểm thử của Go.

Bạn nên biết [hàm](/vi/notes/go/functions/), [xử lý lỗi](/vi/notes/go/errors/) và [interface](/vi/notes/go/interfaces/). Trong ví dụ, struct model chỉ giữ dữ liệu. Quy tắc giữ hàng và phối hợp thanh toán nằm ở use case/service.

## 1. Một test cần bảo vệ lời hứa nào?

Hãy bắt đầu từ điều người dùng hoặc một thành phần khác có thể quan sát. Với đơn hàng, ta có thể cam kết: không tạo kết quả “đã thanh toán” nếu kho không giữ được hàng; khi cổng thanh toán xác nhận từ chối, chỗ hàng đã giữ phải được nhả; khi thanh toán được xác nhận, use case trả về đơn đã thanh toán.

Những câu đó mô tả hành vi. Chúng không phụ thuộc use case đang gọi một helper tên gì, dùng map hay database, hoặc có bao nhiêu dòng code. Nếu một refactor đổi cấu trúc bên trong nhưng vẫn giữ lời hứa, test thường nên tiếp tục qua. Nếu ai xóa bước giữ hàng, test hết hàng phải thất bại.

Một assertion có giá trị vì nó phân biệt hai kết quả mà nghiệp vụ xem là khác nhau. Kiểm tra `payment.called == false` trong ca hết hàng có ý nghĩa: nó chứng minh hệ thống không thu tiền khi chưa giữ được hàng. Kiểm tra mọi hàm helper được gọi đúng một lần, hoặc so sánh toàn bộ trường nội bộ không liên quan, thường chỉ khóa test vào cách cài đặt. Nếu xóa quy tắc mà test vẫn xanh, test đó không bảo vệ quy tắc ấy.

## 2. Đặt test ở tầng sở hữu quy tắc

Giả sử HTTP handler nhận request, chuyển nó thành input rồi gọi `PlaceOrderUseCase.Execute`. Quy tắc “giữ hàng trước khi thu tiền” nằm ở use case, vì đây là nơi điều phối hai cổng và quyết định kết quả nghiệp vụ. Ta gọi entry point của use case, thay các cổng bên ngoài bằng fake nhỏ, rồi quan sát output và những tương tác có ý nghĩa.

Đó là cách đi top-down: bắt đầu ở tầng cao nhất đang sở hữu hành vi cần kiểm tra, nhưng không mặc định phải chạy cả website hay dựng toàn bộ hệ thống. Nếu một hành vi nằm ở handler, test handler. Nếu quy tắc nằm ở use case, gọi use case. Nếu ta cần chứng minh câu SQL và database thật cùng hoạt động, thêm integration test cho adapter hoặc schema. Một end-to-end test có ích cho vài luồng quan trọng, nhưng thường chậm hơn và khó chỉ ra lỗi nằm ở đâu.

| Câu hỏi cần trả lời | Tầng thường phù hợp | Bằng chứng nhận được |
| --- | --- | --- |
| Quy tắc tính toán có đúng với các input biên không? | Hàm hoặc service nhỏ | Input, output và lỗi của quy tắc đó. |
| Use case xử lý hết hàng và lỗi thanh toán ra sao? | Entry point của use case với fake cho các cổng | Kết quả nghiệp vụ và tương tác cần để giữ lời hứa. |
| Handler trả status, header và body nào? | Handler với `httptest.NewRecorder` | Hợp đồng HTTP của handler; chưa kiểm tra mạng hoặc transport thật. |
| HTTP client gửi request và đọc response thế nào? | Client với `httptest` server | Request/response qua HTTP server cục bộ. |
| SQL, transaction hoặc cấu hình thật hoạt động không? | Integration test với phụ thuộc thật | Tương tác của adapter với hệ thống cụ thể. |
| Nhiều thành phần có phối hợp thành luồng người dùng không? | Một số end-to-end test | Hành vi xuyên nhiều ranh giới, với chi phí chạy và chẩn đoán cao hơn. |

Test pyramid thường dùng để nhắc rằng test nhỏ, nhanh và ổn định nên chiếm phần lớn; test tích hợp và end-to-end chỉ bổ sung bằng chứng mà tầng dưới không thể cung cấp. Đây là cách nghĩ về chi phí và độ tin cậy, không phải quota cố định cho mọi dự án. Một unit test không chứng minh database thật đã tạo đúng index; một test end-to-end cũng không thay thế được các ca biên nhỏ, dễ chẩn đoán.

## 3. Theo một đơn hàng qua use case

Ví dụ chỉ tập trung vào một phần quy trình: use case yêu cầu kho giữ hàng, sau đó gửi yêu cầu thanh toán. Giá tiền đã được tính và xác nhận ở bước trước. Để không che giấu quyết định chưa thiết kế, ví dụ chưa lưu đơn vào database; một hệ thống thật cần quy định riêng điều gì xảy ra nếu thanh toán đã thành công nhưng ghi đơn thất bại.

Hợp đồng thanh toán phân biệt ba kết quả. `approved` nghĩa là đã xác nhận thu tiền; `declined` nghĩa là cổng xác nhận không thu tiền; `unknown` nghĩa là ta chưa biết request có được xử lý hay không, chẳng hạn kết nối timeout sau khi cổng đã nhận yêu cầu. Khi kết quả chưa rõ, nhả hàng ngay có thể bán cùng một món cho người khác trong khi giao dịch đầu vẫn được thu tiền.

Ví dụ giả định `Stock.Hold` trả lỗi khi chắc chắn chưa tạo reservation. Nếu dịch vụ kho cũng có thể giữ hàng rồi mất response, hợp đồng tồn kho cần phân biệt kết quả chưa rõ và hỗ trợ đối soát riêng; không thể coi mọi lỗi là “chưa giữ hàng”.

~~~go
package orders

import (
	"context"
	"errors"
	"fmt"
)

var (
	ErrInvalidQuantity       = errors.New("quantity must be positive")
	ErrOutOfStock            = errors.New("not enough stock")
	ErrPaymentDeclined       = errors.New("payment was declined")
	ErrPaymentOutcomeUnknown = errors.New("payment outcome is unknown")
)

type Stock interface {
	Hold(ctx context.Context, sku string, quantity int) (reservationID string, err error)
	Release(ctx context.Context, reservationID string) error
}

type PaymentOutcome uint8

const (
	PaymentUnknown PaymentOutcome = iota
	PaymentApproved
	PaymentDeclined
)

type PaymentResult struct {
	Outcome PaymentOutcome
}

type Payment interface {
	Charge(ctx context.Context, amountCents int64) (PaymentResult, error)
}

type PlaceOrderInput struct {
	SKU         string
	Quantity    int
	AmountCents int64
}

type OrderStatus string

const (
	OrderPaid                      OrderStatus = "paid"
	OrderPaymentPending            OrderStatus = "payment_pending"
	OrderReservationReleasePending OrderStatus = "reservation_release_pending"
)

// Order is plain data returned by the use case.
type Order struct {
	SKU           string
	Quantity      int
	AmountCents   int64
	ReservationID string
	Status        OrderStatus
}

type PlaceOrderUseCase struct {
	stock   Stock
	payment Payment
}

func NewPlaceOrderUseCase(stock Stock, payment Payment) PlaceOrderUseCase {
	return PlaceOrderUseCase{stock: stock, payment: payment}
}

func (u PlaceOrderUseCase) Execute(ctx context.Context, input PlaceOrderInput) (Order, error) {
	if input.Quantity <= 0 {
		return Order{}, ErrInvalidQuantity
	}

	reservationID, err := u.stock.Hold(ctx, input.SKU, input.Quantity)
	if err != nil {
		return Order{}, fmt.Errorf("hold stock: %w", err)
	}

	result, err := u.payment.Charge(ctx, input.AmountCents)
	switch result.Outcome {
	case PaymentApproved:
		if err != nil {
			return Order{
				SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
				ReservationID: reservationID, Status: OrderPaymentPending,
			}, fmt.Errorf("payment outcome unknown: %w", errors.Join(ErrPaymentOutcomeUnknown, err))
		}
		return Order{
			SKU: input.SKU, Quantity: input.Quantity,
			AmountCents: input.AmountCents, ReservationID: reservationID, Status: OrderPaid,
		}, nil

	case PaymentDeclined:
		cause := ErrPaymentDeclined
		if err != nil {
			cause = errors.Join(cause, err)
		}
		if releaseErr := u.stock.Release(ctx, reservationID); releaseErr != nil {
			return Order{
				SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
				ReservationID: reservationID, Status: OrderReservationReleasePending,
			}, errors.Join(cause, fmt.Errorf("release stock reservation: %w", releaseErr))
		}
		return Order{}, cause

	case PaymentUnknown:
		return Order{
			SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
			ReservationID: reservationID, Status: OrderPaymentPending,
		}, fmt.Errorf("payment outcome unknown: %w", errors.Join(ErrPaymentOutcomeUnknown, err))

	default:
		return Order{
			SKU: input.SKU, Quantity: input.Quantity, AmountCents: input.AmountCents,
			ReservationID: reservationID, Status: OrderPaymentPending,
		}, fmt.Errorf("unsupported payment outcome %d: %w", result.Outcome, ErrPaymentOutcomeUnknown)
	}
}
~~~

`Order` không quyết định có nên thanh toán hay giữ hàng. Nó chỉ chứa dữ liệu. Quy tắc nằm ở `PlaceOrderUseCase.Execute`, đúng với ranh giới service/use case: trước tiên xác thực số lượng, tiếp theo giữ hàng, rồi mới gọi cổng thanh toán. Chỉ một kết quả `PaymentApproved` không có lỗi mới tạo `OrderPaid`.

Ta có thể kiểm tra entry point công khai bằng package test bên ngoài, qua constructor và `Execute`. Fake chỉ ghi lại điều cần quan sát: lỗi mà kho trả về, việc cổng thanh toán có được gọi hay không, mã reservation cần nhả. Không cần mock mọi helper bên trong. Import path trong ví dụ là tên minh họa; thay nó bằng module path trong `go.mod` của dự án.

Ví dụ dùng `errors.Join`, API có từ Go 1.20. Nếu dự án cần toolchain cũ hơn, phải thay cách giữ lại nhiều nguyên nhân lỗi và kiểm tra tương thích với phiên bản mục tiêu. Xem [Go 1.20 Release Notes](https://go.dev/doc/go1.20).

~~~go
package orders_test

import (
	"context"
	"errors"
	"testing"

	"example.com/shop/orders"
)

type stockFake struct {
	reservationID string
	holdErr       error
	holdCalled    bool
	heldSKU       string
	heldQuantity  int
	releasedID    string
	releaseErr    error
}

func (s *stockFake) Hold(_ context.Context, sku string, quantity int) (string, error) {
	s.holdCalled = true
	s.heldSKU = sku
	s.heldQuantity = quantity
	return s.reservationID, s.holdErr
}

func (s *stockFake) Release(_ context.Context, reservationID string) error {
	s.releasedID = reservationID
	return s.releaseErr
}

type paymentFake struct {
	result orders.PaymentResult
	err    error
	called bool
	amount int64
}

func (p *paymentFake) Charge(_ context.Context, amount int64) (orders.PaymentResult, error) {
	p.called = true
	p.amount = amount
	return p.result, p.err
}

func TestPlaceOrderRejectsInvalidQuantity(t *testing.T) {
	cases := []struct {
		name     string
		quantity int
	}{
		{name: "zero", quantity: 0},
		{name: "negative", quantity: -1},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stock := &stockFake{reservationID: "hold-16"}
			payment := &paymentFake{}
			useCase := orders.NewPlaceOrderUseCase(stock, payment)

			_, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
				SKU: "shirt-blue", Quantity: tc.quantity, AmountCents: 2500,
			})

			if !errors.Is(err, orders.ErrInvalidQuantity) {
				t.Fatalf("Execute() error = %v, want ErrInvalidQuantity", err)
			}
			if stock.holdCalled || payment.called {
				t.Fatal("invalid quantity reached an external dependency")
			}
		})
	}
}

func TestOutOfStockDoesNotCharge(t *testing.T) {
	stock := &stockFake{holdErr: orders.ErrOutOfStock}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentApproved}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 2, AmountCents: 5000,
	})

	if !errors.Is(err, orders.ErrOutOfStock) {
		t.Fatalf("Execute() error = %v, want ErrOutOfStock", err)
	}
	if !stock.holdCalled || stock.heldSKU != "shirt-blue" || stock.heldQuantity != 2 {
		t.Fatalf("stock hold = (%q, %d), want (shirt-blue, 2)", stock.heldSKU, stock.heldQuantity)
	}
	if payment.called {
		t.Fatal("payment was charged before stock was held")
	}
	if got.Status == orders.OrderPaid {
		t.Fatalf("out-of-stock order has paid status: %+v", got)
	}
}

func TestDeclinedPaymentReleasesHeldStock(t *testing.T) {
	stock := &stockFake{reservationID: "hold-17"}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentDeclined}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentDeclined) {
		t.Fatalf("Execute() error = %v, want ErrPaymentDeclined", err)
	}
	if stock.releasedID != "hold-17" {
		t.Fatalf("released reservation = %q, want hold-17", stock.releasedID)
	}
	if got.Status == orders.OrderPaid {
		t.Fatalf("declined order has paid status: %+v", got)
	}
	if !payment.called || payment.amount != 2500 {
		t.Fatalf("payment call = (%v, %d), want (called, 2500)", payment.called, payment.amount)
	}
}

func TestDeclinedPaymentKeepsReservationWhenReleaseFails(t *testing.T) {
	releaseErr := errors.New("stock service unavailable")
	stock := &stockFake{reservationID: "hold-20", releaseErr: releaseErr}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentDeclined}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentDeclined) || !errors.Is(err, releaseErr) {
		t.Fatalf("Execute() error = %v, want payment decline and release failure", err)
	}
	if got.Status != orders.OrderReservationReleasePending || got.ReservationID != "hold-20" {
		t.Fatalf("Execute() = %+v, want pending release for hold-20", got)
	}
	if stock.releasedID != "hold-20" || !payment.called {
		t.Fatal("use case did not charge and then attempt to release the reservation")
	}
}

func TestUnknownPaymentOutcomeKeepsReservationForReconciliation(t *testing.T) {
	stock := &stockFake{reservationID: "hold-18"}
	payment := &paymentFake{
		result: orders.PaymentResult{Outcome: orders.PaymentUnknown},
		err:    errors.New("gateway timed out"),
	}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if !errors.Is(err, orders.ErrPaymentOutcomeUnknown) {
		t.Fatalf("Execute() error = %v, want ErrPaymentOutcomeUnknown", err)
	}
	if !payment.called || payment.amount != 2500 {
		t.Fatalf("payment call = (%v, %d), want (called, 2500)", payment.called, payment.amount)
	}
	if stock.releasedID != "" {
		t.Fatalf("released reservation %q while payment outcome is unknown", stock.releasedID)
	}
	if got.Status != orders.OrderPaymentPending || got.ReservationID != "hold-18" {
		t.Fatalf("Execute() = %+v, want pending order for hold-18", got)
	}
}

func TestApprovedPaymentReturnsPaidOrder(t *testing.T) {
	stock := &stockFake{reservationID: "hold-19"}
	payment := &paymentFake{result: orders.PaymentResult{Outcome: orders.PaymentApproved}}
	useCase := orders.NewPlaceOrderUseCase(stock, payment)

	got, err := useCase.Execute(context.Background(), orders.PlaceOrderInput{
		SKU: "shirt-blue", Quantity: 1, AmountCents: 2500,
	})

	if err != nil {
		t.Fatalf("Execute() error = %v, want nil", err)
	}
	if got.Status != orders.OrderPaid || got.SKU != "shirt-blue" || got.Quantity != 1 {
		t.Fatalf("Execute() = %+v, want paid order for one shirt-blue", got)
	}
	if !stock.holdCalled || !payment.called {
		t.Fatal("approved order was returned without reserving stock and charging payment")
	}
	if stock.heldSKU != "shirt-blue" || stock.heldQuantity != 1 || payment.amount != 2500 {
		t.Fatalf("dependency inputs = stock(%q, %d), payment(%d); want stock(shirt-blue, 1), payment(2500)", stock.heldSKU, stock.heldQuantity, payment.amount)
	}
}
~~~

Các test kiểm tra sáu tình huống liên quan. Số lượng không hợp lệ phải bị từ chối trước khi gọi dependency. Hết hàng phải trả `ErrOutOfStock` và không gọi thanh toán. Cổng xác nhận từ chối thì use case yêu cầu nhả đúng reservation; nếu nhả thất bại, kết quả phải giữ lại mã reservation và cả hai nguyên nhân lỗi để caller có thể xử lý tiếp. Timeout không xác nhận được kết quả phải trả trạng thái chờ đối soát kèm mã reservation thay vì kết luận nhầm rằng giao dịch thất bại. Khi thanh toán được xác nhận thành công, đơn chỉ được trả về trạng thái `paid` sau khi kho đã giữ hàng và cổng thanh toán đã được gọi. Các assertion đó liên quan trực tiếp tới hậu quả nghiệp vụ.

Nếu logic bỏ qua kết quả giữ hàng rồi vẫn đi tới thanh toán, test `TestOutOfStockDoesNotCharge` sẽ thấy payment được gọi hoặc nhận kết quả khác. Test phải đỏ. Câu hỏi này là một phép tự kiểm tra hữu ích: nếu xóa chính quy tắc mà ta nói muốn bảo vệ, liệu bộ test có còn xanh không?

Ví dụ vẫn có giới hạn. Khi kết quả thanh toán chưa rõ, use case trả về đơn `payment_pending` kèm reservation ID và lỗi; khi thanh toán đã bị từ chối nhưng nhả hàng thất bại, nó trả `reservation_release_pending` cùng mã giữ hàng và cả lỗi thanh toán lẫn lỗi giải phóng. Caller phải lưu những trạng thái chờ này để có thể đối soát hoặc thử cleanup lại. Nếu caller bỏ kết quả mỗi khi thấy error, mã reservation sẽ mất và ví dụ không an toàn để dùng nguyên trạng. Ví dụ cũng chưa xử lý idempotency khi client retry, hay trường hợp request bị hủy trong lúc phải nhả hàng. Cơ chế lưu trạng thái, timeout bù trừ và transaction phải được xác định cùng kiến trúc thực.

## 4. TDD tạo vòng phản hồi; nó không tự thiết kế kiến trúc

Trong **Test-Driven Development (TDD)**, ta viết một ví dụ thất bại cho hành vi còn thiếu, thêm lượng code nhỏ nhất để ví dụ qua, rồi dọn thiết kế khi đã có bằng chứng. Có thể nhớ nhịp này là **red → green → refactor**:

1. **Red:** viết test thể hiện một kết quả mong muốn rồi xác nhận test thất bại vì lý do đúng. Test không chạy hoặc thất bại do sai cấu hình chưa phải bằng chứng cho rule.
2. **Green:** viết đủ code sản phẩm để test qua. Nếu test vẫn đỏ, tìm nguyên nhân; đừng thêm nhiều tính năng ngoài hành vi đang làm.
3. **Refactor:** cải thiện cấu trúc trong khi test tiếp tục xanh. Nếu thay đổi ý nghĩa nghiệp vụ, thêm ví dụ mới trước khi sửa.

*Clean Code* diễn đạt TDD thành ba luật chặt hơn, được giải thích ở phần so sánh ngay dưới đây. Mục tiêu là tạo vòng phản hồi rất ngắn, tính bằng giây; đó là kỷ luật tập trung vào một thay đổi nhỏ, không phải bằng chứng rằng code đúng mọi tình huống.
Preface của Siddiqui tóm cách làm bằng hai guardrail gần với nhịp này: chỉ viết code sản phẩm để làm test đỏ qua; chỉ refactor khi và chỉ khi test xanh. Ông cũng phân biệt viết test sau code — tốt hơn không có test — với test-first, vốn tạo lực ép để không thêm độ phức tạp tùy tiện. Cả hai cách diễn đạt đều là kỷ luật phản hồi, không bảo đảm code đơn giản nhất hay đúng ngoài những hành vi được kiểm tra.

Chương “Testing Disciplines” trong *Clean Code* phân biệt ba nhịp làm việc. Chúng khác nhau ở thứ tự viết test/code và việc một bước nhỏ được giữ lại như thế nào:

| Kỷ luật | Thứ tự và độ dài nhịp | Điều kiện để khép một nhịp | Đổi lại |
| --- | --- | --- | --- |
| **TDD** | Test trước; vòng phản hồi rất ngắn, tác giả hình dung tính bằng giây. | Viết test cho hành vi còn thiếu; lúc đầu nó có thể chưa compile. Thêm lượng code tối thiểu để test chạy và đỏ vì assertion, rồi sửa để xanh và refactor. | Buộc ta làm rõ hành vi trước khi mở rộng implementation, nhưng ba luật khó theo lúc mới tập nếu chưa có kỹ năng và sự chuẩn bị phù hợp. |
| **TCR** (*Test && Commit \|\| Revert*) | Không bắt buộc test trước; mỗi lần lưu file đều kích hoạt test. | Nếu cả bộ test qua, script commit thay đổi; nếu đỏ, script revert thay đổi vừa lưu. | Buộc bước đi rất nhỏ. Martin nói ông thấy TCR căng thẳng, trong khi người khác có thể thích nó hơn TDD. |
| **Small Bundles** | Có thể viết code trước, test trước, hoặc xen kẽ; một bundle kéo dài hơn, tác giả so sánh phút với nhịp vài giây của TDD/TCR. | Kết thúc bundle nhỏ với test chạy qua và độ bao phủ đủ cho các nhánh, điều kiện liên quan. | Cho thứ tự linh hoạt hơn; nếu “bundle nhỏ” phình to hoặc test không kiểm tra hành vi có nghĩa thì tên gọi không cứu được chất lượng. |

Martin ghi TCR là kỷ luật Kent Beck đề xuất năm 2018; Small Bundles là gợi ý John Ousterhout trao đổi với ông khi viết ấn bản này. Martin không xem bundle là bản TDD/TCR bị làm loãng: ông cho rằng một bundle nhỏ được kiểm tra đủ các nhánh vẫn có thể hữu ích như các nhịp chặt hơn. Đó là đánh giá của tác giả. Ông nhận ra những nhịp này có thể nghe tẻ nhạt, chậm và ngắt mạch tập trung; ông so sánh chúng với checklist của phi công và những thủ tục phải nhớ ngay khi thời gian quá gấp để tra checklist. Ý của ví dụ là chọn kỷ luật có chủ đích, không làm theo máy móc. Điều cần giữ là kiểm tra phù hợp với rủi ro và không đánh đổi bằng chứng cho sự tiện tay.

Ba luật TDD trong chương làm rõ vì sao vòng này nhỏ: chưa viết code sản phẩm cho tới khi có test đỏ; chỉ viết lượng test vừa đủ để test thất bại hoặc chưa biên dịch; sau đó chỉ viết lượng code sản phẩm vừa đủ để giải quyết thất bại hiện tại. Khi test xanh, ta viết thêm test cho hành vi kế tiếp. Martin lưu ý đây không phải một mẹo một dòng; người mới có thể thấy khó và nản nếu cố làm theo luật trước khi luyện được kỹ năng cần thiết. Trong ví dụ Go, test ban đầu có thể chưa biên dịch vì API còn thiếu; sau khi thêm đúng cấu trúc tối thiểu, assertion mới chỉ ra hành vi nào chưa có. Lỗi cấu hình hoặc test không chạy vẫn không phải “đỏ” có ích.

TCR tự động lưu một trạng thái xanh và bỏ trạng thái đỏ. Đây là cơ chế rất cụ thể, không chỉ là lời nhắc “test thường xuyên”. Vì script có thể xóa phần đang làm khi test đỏ, nhóm cần hiểu rõ phạm vi revert, lưu lại điều có giá trị và chọn xem nhịp này có phù hợp cách làm việc hay không. Small Bundles bớt ràng buộc thứ tự, nhưng “nhỏ” vẫn có nghĩa là người đọc xem được thay đổi và test thực sự kiểm tra những nhánh đã thêm.

Test cũng ảnh hưởng thiết kế. Khi một use case khó gọi nếu không khởi động database, network và server, ta có thể đang trộn nhiều trách nhiệm hoặc tạo ranh giới phụ thuộc khó thay thế. Tách một HTTP handler mỏng khỏi logic nghiệp vụ là ý tưởng **Humble Object**: phần khó kiểm thử được giữ nhỏ, còn chính sách quan trọng nằm ở phần có thể gọi trực tiếp. Điều đó không có nghĩa phải tạo interface cho mọi hàm. Hãy tạo ranh giới khi nó làm dependency thật sự cần thay thế hoặc làm rõ hợp đồng.

Lời nói đầu của Konstantin Läufer trong *Learning Test-Driven Development* nối khả năng kiểm thử với quy trình và kiến trúc: khi muốn kiểm tra hành vi một cách đáng tin, ta thường phải làm rõ trách nhiệm và ranh giới. Ông gọi testability là một thuộc tính chất lượng rất quan trọng; đây là quan điểm của tác giả lời nói đầu, không phải thứ hạng phổ quát hay bảo đảm rằng viết test tự động sẽ tạo ra kiến trúc tốt.

Chương này cũng dùng một timer để cho thấy vì sao nên điều khiển thời gian qua một ranh giới có thể thay thế; phần 7 theo ví dụ đó bằng một phép thử Go có thể lặp lại.

Test code cũng là code được duy trì. Nếu setup lặp lại khó hiểu, assertion không nêu kỳ vọng, hoặc helper che mất hành vi, bộ test sẽ chậm đọc và mất độ tin cậy. Một test xanh chỉ có ích nếu người đọc hiểu nó đang xác nhận điều gì. TDD có thể khuyến khích chia nhỏ và giảm coupling, nhưng không tự đảm bảo kiến trúc tốt; test có thể quá phụ thuộc nội bộ, bỏ sót nhánh hoặc lặp lại cùng một giả định sai.

Khi test chạy nhanh và diễn đạt rõ, chúng giúp ta nhận phản hồi sớm, sửa code với độ tự tin cao hơn và cho người đọc một dạng tài liệu thực thi về cách các trường hợp cụ thể phải hoạt động. Những lợi ích ấy có giới hạn: test không biến thay đổi rủi ro thành an toàn tuyệt đối, và tài liệu sẽ gây hiểu nhầm nếu assertion lỏng hoặc đã lệch khỏi yêu cầu.

Martin nói một suite đủ đáng tin có thể hỗ trợ những quyết định quan trọng, chẳng hạn triển khai hệ thống hoặc chuyển bản build từ DEV sang QA. Đó là kinh nghiệm và mức tin tưởng ông kể về nhóm của mình; không nên rút thành quy tắc “test xanh là ship”. Một quyết định như vậy chỉ có cơ sở khi suite kiểm tra đúng các hành vi quan trọng và nhóm có lý do để tin vào bằng chứng của nó.

Trong phần Reprise, Martin gom bốn lợi ích ông kỳ vọng: giảm thời gian debug, có tài liệu thực thi ở mức thấp, dùng suite đáng tin để hỗ trợ quyết định triển khai, và tạo thiết kế ít coupling hơn. Ông nói các lợi ích ấy chưa phải lý do cốt lõi để theo kỷ luật; chúng nối về mục tiêu giữ code sạch để ta không sợ sửa và code không tiếp tục xuống cấp. Đây là lập luận của tác giả, không bảo đảm mọi suite tự tạo được cả bốn kết quả.

Martin trình bày ba kỷ luật này như cách làm ở tầng chiến thuật, sau khi đã suy nghĩ chiến lược về thiết kế. Ông gọi cách suy nghĩ trước đó là **hammock-driven development**: dành thời gian nghĩ về hướng đi, rồi thường xuyên đưa giả định trở lại code để kiểm tra. Chỉ lập kế hoạch nhiều tháng mà không đưa ý tưởng trở lại code là nguy hiểm; viết code mà không có hướng thiết kế cũng vậy. Test nhìn hệ thống từ phía người dùng và có thể giúp ta kiểm tra thiết kế cục bộ. Tuy nhiên, theo chính đánh giá của ông, TDD hỗ trợ kiểm tra thiết kế cấp thấp hơn là kiến trúc tổng thể; code vẫn có thể được xây bằng TDD mà tạo thành một thiết kế tệ. Vì vậy, test giúp ta kiểm tra quyết định đã mô tả, chứ không tự chọn ranh giới dịch vụ hay cấu trúc toàn hệ thống.

Nhịp phản hồi ngắn cũng giải thích một số lợi ích Martin kỳ vọng. Nếu trạng thái xanh gần nhất chỉ cách đây vài phút, thay đổi gây lỗi thường nằm trong một khoảng nhỏ hơn để ta điều tra; quay lại trạng thái xanh rồi thử lại có thể dễ hơn tìm lỗi trong một chuỗi thay đổi dài. Ông kể TDD đã giảm đáng kể thời gian debug của mình, nhưng đây là kinh nghiệm và lập luận của tác giả, không phải bảo đảm rằng mọi lỗi sẽ biến mất hay không cần debugger.

Các test nhỏ còn có thể làm ví dụ dùng được cho người đọc code: một nhóm test chỉ cách tạo object qua các trường hợp được hỗ trợ; nhóm khác cho thấy gọi API ra sao. Mỗi test nên đứng riêng đủ để người đọc hiểu nó chuẩn bị gì và đang xác nhận điều gì. Theo Martin, chúng là tài liệu thực thi ở mức thấp vì chạy được và bám theo implementation. Chúng không thay cho tài liệu cấp cao về mục tiêu, kiến trúc hoặc lý do hệ thống có hành vi ấy; test xanh cũng có thể nhất quán với một yêu cầu đã bị hiểu sai.

Chương cảnh báo điều xảy ra khi test chỉ được viết sau khi module đã hình thành. Nếu module gắn chặt với OS, database hoặc network, người viết có thể bỏ qua test khó, để lại lỗ hổng rồi vẫn coi cả suite xanh là bằng chứng đủ. Viết test cùng với code buộc ta phải tạo một ranh giới có thể gọi và kiểm soát dependency; sự tách biệt này làm module dễ kiểm thử hơn. Mức tự tin chỉ có ý nghĩa khi test chạm đúng hành vi, bao phủ các nhánh cần thiết và không né những trường hợp khó. Coverage cao riêng lẻ không chứng minh assertion đúng. Trong ví dụ timer, tác giả còn dọn test sau khi chúng chạy qua rồi giữ test cùng package nguồn với code; phần 10 nói rõ lựa chọn tương ứng giữa package Go nội bộ và package test bên ngoài.

Ở cuối trang 335, Martin quay lại hình ảnh trong Chương 1: code xuống cấp có thể khiến người lập trình sợ sửa vì lo làm hỏng thêm. Sang trang 336, ông cho thấy một chuỗi sửa rất nhỏ: đổi tên biến, chạy test; tách hàm, chạy test; chuyển hàm sang lớp khác khiến test đỏ, hoàn tác; rồi chuyển đúng chỗ và test xanh. Đây là ví dụ về cách một suite chạy nhanh giúp khoanh vùng thay đổi gây lỗi. Nó chỉ tạo cảm giác an toàn khi test có thể tin cậy và bao phủ hành vi liên quan; test không làm mọi refactor “không có rủi ro”. Xem thêm [bài refactor và giữ an toàn hành vi](/vi/notes/go/refactoring-behavior-and-change-safety/) để phân biệt thay đổi cấu trúc với thay đổi nghiệp vụ.

Martin cũng nêu những phần hệ thống khó tự động kiểm thử: tương tác vượt ranh giới phần cứng, hình ảnh cuối trên màn hình, di chuyển chuột, dữ liệu đi qua socket, API của framework khó thay thế và kết quả chủ quan như font hay cách trình bày báo cáo. Ông không nói rằng các phần đó tuyệt đối không thể kiểm thử; thường thì việc dựng test đủ đáng tin tốn kém hoặc không thực tế. Ông còn hỏi mở rằng kiểm thử kết quả do AI tạo ra thế nào, đồng thời thừa nhận danh sách khó khăn có thể chưa đầy đủ. Khi không thể tự động phán định kết quả, ta vẫn cần người đánh giá; test có thể kiểm tra những thuộc tính khách quan đã xác định, nhưng không tự quyết định cái gì “trông đúng”. Với đầu ra AI, xem thêm [bài đặc tả và kiểm chứng code AI](/vi/notes/go/ai-assisted-coding-and-verification/) về oracle độc lập và ví dụ kỳ vọng.

Một cách giảm ảnh hưởng là giữ phần khó kiểm thử thật mỏng, chuyển nhiều logic ra khỏi phần cứng/framework và đặt lớp cách ly giữa adapter với code nghiệp vụ. Martin gọi cách tách này là **Humble Object Pattern**. Trong ứng dụng Go, một HTTP handler, driver database hay phần nối framework nên chuyển input/output ở rìa; quy tắc nghiệp vụ nằm trong service/use case có thể gọi trực tiếp. Không cần biến mọi dependency thành interface: chỉ tạo seam cho ranh giới thực sự khó điều khiển hoặc cần thay thế. Lựa chọn framework cũng có thể ảnh hưởng bao nhiêu code buộc phải nằm trong vùng khó test.

Martin kể ứng dụng Java dùng Swing của mình chỉ đạt khoảng 70% coverage vì phần code chạm Swing rất khó kiểm thử, và ông có thể refactor phần đã tách khỏi Swing dễ hơn phần còn lại. Đây là kinh nghiệm về một framework cụ thể, không phải mục tiêu coverage nên áp cho Go hay ứng dụng hiện nay. Coverage cho biết code nào được chạy trong test; nó không nói assertion có đúng hay người dùng thấy giao diện đẹp.

Một suite lớn cũng trở thành sản phẩm cần bảo trì. Martin hình dung đội theo các kỷ luật này có thể viết hàng chục test mỗi ngày, hàng trăm mỗi tháng và hàng nghìn mỗi năm; tổng test có thể ngang với code sản phẩm và tạo gánh nặng quản lý. Đây là quy mô ông nêu để hình dung, không phải chỉ tiêu. Ông kể một nhóm từng cho phép test viết “quick and dirty”: tên biến mơ hồ, hàm dài, cấu trúc rối. Khi production code đổi, test bẩn khó sửa hơn và thường tốn nhiều công để thêm case; cuối cùng nhóm bỏ suite, mất khả năng phát hiện regression, lỗi tăng và mọi người lại sợ refactor. Martin kết luận test bẩn có thể tương đương, thậm chí tệ hơn, không có test vì chi phí bảo trì có thể khiến cả suite bị vứt bỏ. Đây là lập luận qua kinh nghiệm huấn luyện nhóm, không phải kết quả đo cho mọi dự án. Bài học thực tế là test code cần được thiết kế, đặt tên và làm sạch như code sản phẩm.

Ở phần **Tests Enable the -ilities**, Martin cho rằng test sạch và chạy nhanh giúp code linh hoạt, dễ bảo trì và tái sử dụng vì nhóm bớt sợ thay đổi. Ông mô tả coverage càng cao thì nỗi sợ càng thấp, nhưng cần đọc đó là quan điểm của tác giả, không phải quan hệ đo lường tuyến tính. Một suite có coverage cao mà kiểm tra sai yêu cầu vẫn có thể xanh. Hãy ưu tiên test các hành vi và nhánh có hậu quả thật, giữ assertion dễ hiểu, và tách vùng khó kiểm thử khỏi phần còn lại; khi ấy test mới hỗ trợ cải thiện thiết kế theo thời gian.

The *Clean Code* APP19 debate (PDF pp.636–640) asks whether TDD encourages design or pushes developers into an overly tactical cadence. Ousterhout agrees unit tests matter but doubts TDD uniquely reduces debugging or coupling; Martin replies that short cycles help locate faults and that testability can expose boundaries. They disagree about tests as documentation and whether mocks force unnecessary abstractions, but share the view that a trustworthy unit-test suite makes refactoring less frightening. Ousterhout worries that TDD gives too little guidance on when and what to refactor; Martin argues that strategic design thought can be independent of the test/code cadence. This is a practitioner debate, not a controlled comparison. In Go, choose a cadence based on uncertainty, reviewability, and design complexity; tests protect stated behavior but do not choose architecture. [The note on TDD through small changes](/vi/notes/go/tdd-small-cycles-and-service-design/) records the full arguments.

## 5. Phân biệt test quy tắc với acceptance test

Test use case trong ví dụ thường gần với unit test: ta chạy code của use case, còn kho và thanh toán là fake. **Acceptance test** trả lời câu hỏi ở cấp yêu cầu: tính năng được coi là hoàn tất khi người dùng hoặc bên nghiệp vụ nhìn thấy kết quả nào? Martin xem đây là kỷ luật mà lập trình viên khó tự quyết nếu thiếu sự tham gia của doanh nghiệp. Ông cũng nhận xét nhiều doanh nghiệp vào thời điểm viết sách chưa sẵn sàng tham gia đúng mức; đây là quan sát của ông, không phải quy luật cho mọi tổ chức. Ông mở đầu bằng quy trình QA “duyệt” việc triển khai: nếu QA quyết định dựa trên bộ test họ chạy, thì trên thực tế chính các test đó mới là yêu cầu có hiệu lực, bất kể tài liệu yêu cầu viết gì. Trong mô hình nghiêm ngặt ông mô tả, BA và QA viết kịch bản theo từng tính năng trước lúc triển khai: BA tập trung vào luồng thành công; QA chủ động tìm nhiều cách hệ thống có thể thất bại. QA không phải người chạy đi chạy lại chúng; Martin cho rằng lập trình viên không muốn lặp đi lặp lại thao tác thủ công nên sẽ tự động hóa bộ test mà họ phải chạy. Họ còn cần chứng minh automation thực sự kiểm tra điều người viết đã mô tả. Vì vậy, ngôn ngữ test phải dễ hiểu và đủ đơn giản để BA/QA có thể đọc, lý tưởng nhất là tự viết. Nếu họ chưa quen viết đặc tả chi tiết, lập trình viên có thể cùng soạn; bước đầu là để người liên quan đọc và xác nhận, rồi giúp họ dần tự viết. Tên vai trò và cách tổ chức ngoài đời có thể khác; điểm quan trọng là cùng chịu trách nhiệm về một tiêu chí có thể kiểm chứng.

Mẫu **Given–When–Then** cho ta câu chuyện: *Given* kho không đủ áo, *When* khách đặt hai chiếc, *Then* đơn không được thanh toán. Trong code, nó thường tương ứng với **Arrange–Act–Assert**: chuẩn bị trạng thái, gọi hành động, so kết quả với kỳ vọng. Chương xem công cụ như FitNesse, JBehave, SpecFlow hay Cucumber là thứ yếu: điều cốt lõi là mô tả rõ **input, action, expected output**. Bảng FitNesse ở trang 352 kiểm tra “widget should render”: wiki text là input, render là hành động, HTML là output. Các hàng cho thấy văn bản thường giữ nguyên; cú pháp in nghiêng/in đậm thành thẻ `<i>`/`<b>`; lệnh căn giữa thành `<center>`; `!1` đến `!6` thành thẻ heading tương ứng; URL và đường dẫn file thành link; còn một từ wiki chưa tồn tại tạo link “missing wiki word” để người dùng tạo trang. Cùng một kịch bản có thể viết bằng GWT trong văn bản thường hoặc bảng tính/trình soạn thảo đơn giản, miễn kết quả mong đợi đủ rõ để tự động hóa. AAA và GWT giúp gọi tên ba phần của suy luận này; không cần ép mọi test Go phải có ba comment nếu tên test và code đã nói rõ chúng.

Các acceptance test được viết cùng lúc hoặc ngay trước feature; theo ví dụ sprint của tác giả, BA/QA viết chúng trong những ngày đầu và mục tiêu là tất cả đều xanh vào cuối sprint. Khi đã vượt qua, test được giữ trong suite. Suite đó trở thành tiêu chí “done”: feature chưa hoàn tất cho tới khi các kịch bản chấp nhận của nó đạt, và toàn bộ suite là tài liệu yêu cầu đang được duy trì cho hệ thống. BA/QA phải diễn đạt đủ đặc tả của feature và qua test đó xác nhận feature đã hoàn thành, hoạt động đúng. Điều này đặt trách nhiệm lớn lên người viết yêu cầu; nếu họ chưa quen, lập trình viên cùng soạn với họ trước khi chuyển dần quyền viết test.

Martin mô tả “continuous build” của thời điểm xuất bản là một quy trình chạy mỗi lần lập trình viên đưa code vào source control; chú thích của sách làm rõ mục tiêu là trong vài phút. Quy trình build từ source, chạy cả unit test tự động lẫn acceptance test tự động và công khai kết quả—thường qua email—để cả nhóm theo dõi trạng thái. Nếu một acceptance test từng xanh bị hỏng, nhóm cần điều tra và sửa ngay trước khi làm thay đổi khác; để lỗi tích tụ khiến không còn biết thay đổi nào làm hỏng feature. Đây là quy trình sách mô tả, không phải định nghĩa bắt buộc cho mọi CI hiện nay. Acceptance test thường đi qua ranh giới rộng hơn unit test và có thể tốn kém hơn. Nếu suite thiếu kịch bản, không theo kịp yêu cầu hoặc không còn ai hiểu, dòng CI xanh không đáng tin; tiêu chí “done” phải được duy trì cùng sản phẩm.

Ở kết luận, Martin đánh giá acceptance testing là một trong những điểm yếu của phát triển phần mềm trong nửa đầu thế kỷ XXI và kêu gọi doanh nghiệp với lập trình viên cùng tạo ngôn ngữ, quy trình để BA/QA mô tả chính thức yêu cầu còn lập trình viên nhanh chóng kiểm tra chúng. Ông cho rằng AI làm nhu cầu ấy quan trọng hơn; đây là nhận định của tác giả trong bối cảnh xuất bản, còn cách vận hành cụ thể vẫn cần phù hợp với tổ chức.

## 6. Tổ chức test Go để đọc và chạy có chủ đích

Khi nhiều input đi qua cùng một cấu trúc hành động và assertion, **table-driven test** cùng `t.Run` giúp gom phần lặp vào một chỗ. Mỗi hàng có tên, input và kỳ vọng; tên subtest giúp chọn riêng một trường hợp bằng `go test -run`. Cách này hợp với các biến thể như số lượng bằng 0, âm hoặc dương.

`TestPlaceOrderRejectsInvalidQuantity` phía trên dùng table-driven test vì số 0 và số âm có cùng cách chuẩn bị, hành động và assertion nghiệp vụ. Mỗi subtest có tên riêng, gọi use case thật và xác nhận input không hợp lệ bị chặn trước khi chạm vào dependency bên ngoài.

Ví dụ #85 trong *100 Go Mistakes* làm rõ vì sao cách này giảm phần lặp. Hàm `removeNewLineSuffixes` cần xử lý năm input: chuỗi rỗng, kết thúc bằng `\n`, kết thúc bằng `\r\n`, có nhiều `\n` ở cuối, và không có newline. Năm hàm test riêng sẽ lặp lại cùng lời gọi, giá trị mong đợi, phép so sánh và cách báo lỗi; bảng chỉ thay dữ liệu của từng ca, còn hành vi được gọi và assertion viết một lần. `t.Run` cho mỗi hàng một tên riêng, nên runner báo ca nào thất bại và có thể chọn một ca bằng `go test -run 'TestRemoveNewLineSuffix/ending_with_CRLF' -v`. Tên nên nói về điều kiện đang kiểm tra; nếu cách chuẩn bị hoặc câu hỏi nghiệp vụ khác hẳn, tách thành test riêng sẽ dễ đọc hơn.

Không phải test nào cũng nên ép vào bảng. Nếu mỗi ca có cách chuẩn bị, hành động và hậu quả khác nhau, các hàm test riêng thường kể câu chuyện rõ hơn. Dùng slice khi thứ tự cần ổn định; map có thể chạy theo thứ tự khác nhau, hữu ích để làm lộ phụ thuộc thứ tự nhưng không nên dùng khi kết quả cần trình tự dễ đọc.

Một closure subtest có thể giữ biến vòng lặp. Với module có dòng `go 1.22` trở lên, biến khai báo trong `for` có một instance mới ở mỗi vòng; code cũ có thể cần `tc := tc` trước closure nếu các vòng đang dùng chung biến. Hãy xem dòng `go` trong `go.mod`, vì phiên bản ngôn ngữ của module quyết định semantics này. Khi gọi `t.Parallel`, subtest tạm dừng tại đó và chỉ chạy tiếp sau khi hàm test cha trả về. Vì vậy, phải hiểu biến closure và state dùng chung trước khi bật song song. [Go 1.22 Release Notes](https://go.dev/doc/go1.22) ghi chi tiết thay đổi.

Hình kim tự tháp kiểm thử trong sách gợi ý một cách cân bằng suite: unit test thường rẻ, nhanh và ổn định hơn; integration test và end-to-end test đi qua nhiều thành phần nên chậm, phức tạp và dễ phụ thuộc môi trường hơn. Đây là hướng dẫn để bố trí feedback, không phải luật rằng mọi dự án phải có một tỉ lệ test cố định. Câu hỏi quan trọng là test nào đủ gần để chạy thường xuyên, và test nào cần môi trường thật để kiểm tra hợp đồng giữa các thành phần.

Go có ba cách chọn nhóm test, nhưng phạm vi của chúng khác nhau:

- **Build tag chọn cả file.** Đặt `//go:build integration` ở đầu file test, trước `package` và cách phần còn lại bằng một dòng trống. `go test -tags=integration` chọn các file có điều kiện tag phù hợp, nhưng các file không có tag vẫn được chọn. Vì vậy tag `integration` không tự có nghĩa “chỉ chạy integration test”; nếu hai nhóm cần loại trừ nhau, file unit có thể dùng `//go:build !integration`. Khi tag không được bật, file test integration bị loại khỏi lần build nên test không xuất hiện như một test bị skip.
- **Biến môi trường chọn từng test lúc chạy.** Một test có thể kiểm tra `os.Getenv("INTEGRATION")` rồi gọi `t.Skip("requires integration environment")` khi điều kiện chưa có. Test vẫn được biên dịch và runner báo rõ nó bị skip. Đổi lại, CI phải đặt biến đúng ở job cần chạy nhóm đó; nếu không, một nhóm test có thể luôn bị bỏ qua.
- **Short mode chọn theo thời lượng của từng test.** Test kiểm tra `testing.Short()` rồi skip phần chạy lâu khi lệnh dùng `go test -short`. Khác build tag cấp file, cách này cho phép giữ test ở cùng file và quyết định bỏ qua ngay trong hàm test.

Ba cách trên có thể kết hợp: tag hoặc biến môi trường phân nhóm môi trường cần thiết; short mode rút ngắn vòng phản hồi cục bộ. Ghi rõ lệnh nào chạy từng nhóm trong CI để việc “xanh” không che mất một test chưa hề được thực thi. Xem tài liệu [build constraints](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Build_constraints), [package `testing`](https://pkg.go.dev/testing@go1.27.4#Short) và [cờ `go test`](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags).

Các chế độ chạy khác cũng giúp tìm phụ thuộc ẩn:

- `t.Parallel()` tạm dừng test hiện tại; test chỉ được tiếp tục cùng các test song song khác sau khi test cha trả về và các test không song song đã hoàn tất. Nó có thể giảm thời gian suite, nhưng không reset package global hay tự cô lập file, database và port dùng chung. Phần [fixture và quyền sở hữu state](/vi/notes/go/testing-fixtures-isolation-and-order/) giải thích giới hạn này và cờ `-parallel`.
- `go test -shuffle=on -v ./...` xáo trộn thứ tự test và benchmark, rồi in seed để có thể điều tra một lần chạy cụ thể. Khi gặp lỗi, chạy lại cùng tập package với seed được in, chẳng hạn `go test -shuffle=1636399552801504000 -v ./...`; thay seed bằng giá trị thực tế từ output. Một seed giúp tái hiện thứ tự đã quan sát, không chứng minh mọi thứ tự khác đều an toàn. Xáo trộn chỉ làm lộ dependency dùng chung; nó không reset fixture hay sửa state bị rò.

Phân loại giúp ta chọn test nhanh/chậm hoặc unit/integration, nhưng không làm test tự đáng tin hơn. `t.Parallel`, `-shuffle`, build tag và short mode chỉ có ích khi suite định nghĩa nhóm nào phải chạy, lúc nào chạy và CI thực sự gọi lệnh tương ứng.

### Một test chỉ có giá trị khi runner thực sự gọi nó

Chương 6 bắt đầu bằng nhận xét rằng các test JavaScript hiện nằm lẫn trong một file lớn, chưa có cấu trúc và khó thấy phần dữ liệu mỗi test dùng. Bảng 6-1 liệt kê năm mục tiêu: bỏ một test nhân tiền bị xem là trùng (phần lý do nằm ở bài TDD), gom test vào các method có tên diễn tả ý định, tự chạy cả test mới, giữ output thành công ngắn nhưng vẫn hiện đủ lỗi, và tiếp tục chạy các test sau khi một assertion thất bại. Cách tổ chức bằng class/method thuộc ví dụ JavaScript; Go dùng các hàm `TestXxx(*testing.T)`.

Trang 112 nêu một vấn đề cụ thể: nếu suite không in gì, người viết chưa biết mọi test đều xanh hay có test hỏng nhưng chưa hề được gọi. Trong Go, `go test` tự tìm hàm test trong file `_test.go`; output mặc định tóm tắt package thành công, còn `go test -v` hiện tên từng test. Vì vậy, cần đọc kết quả chạy và chọn mức output phù hợp; chỉ thấy terminal im lặng ở từng test không đủ để kết luận test bị bỏ qua.

### Tự kiểm tra đường phản hồi, rồi để runner làm phần lặp lại

Bảng 6-2 trên trang 113 điều chỉnh nhịp Red–Green–Refactor cho một suite vốn im lặng khi xanh: chạy toàn bộ test để xác nhận trạng thái ban đầu; refactor từng bước nhỏ và chạy lại; nếu chưa thấy lỗi, cố ý làm hỏng một assertion để kiểm tra nó có được gọi và báo lỗi không; sửa lại assertion rồi chạy tới xanh. Đây là kiểm tra tạm thời cho đường phản hồi, không phải bằng chứng rằng test bao phủ mọi hành vi hay rằng có thể bỏ qua test đỏ.

Trang 114 cho thấy vì sao việc tổ chức test chưa đủ. Tác giả cố ý đổi expected trong test nhân tiền từ 20 thành 2.000 nhưng vẫn không thấy lỗi, vì các method trong `MoneyTest` chưa được gọi. Thêm `runAllTests` và gọi nó mới làm assertion lỗi hiện ra. Chương tách bài toán tự động chạy test thành hai phần: tìm tên method theo quy ước bắt đầu bằng `test`, rồi gọi từng method. Ban đầu sách liệt kê tên thủ công; trang 116 chuyển sang duyệt các property do prototype của `MoneyTest` định nghĩa, lọc function có tên bắt đầu bằng `test`, và dùng reflection để gọi chúng. Cơ chế prototype/reflection là chi tiết riêng của JavaScript, không phải mẫu triển khai cho Go.

Ở trang 117, runner in tên từng test trước khi gọi để lượt chạy xanh vẫn cho thấy tiến độ. Trang 118 bọc mỗi lần gọi bằng `try/catch`: assertion error được in để runner còn chạy test tiếp theo; lỗi loại khác được ném tiếp, tránh che lỗi lập trình như `TypeError` hay `ReferenceError`. Trong Go, `go test` đã tự khám phá hàm `TestXxx(*testing.T)`. Output mặc định tóm tắt package; `-v` hiện tên test. `t.Error` ghi nhận lỗi rồi tiếp tục trong test hiện tại, `t.Fatal` dừng test đó, còn `-failfast` ngăn runner khởi chạy test mới sau lỗi đầu tiên. Không cần tự viết reflection runner hay bắt panic để đạt các mục tiêu trên.

Trang 119 tổng kết đủ các mục tiêu và ghi một commit local trong repository sách. Đây là checkpoint của ví dụ nguồn; không phải thao tác trên repository notes này. Trang 120 kết thúc chương và p121 mở Chương 7.

## 7. Làm thời gian và bất đồng bộ bớt chập chờn

Một test **flaky** đôi khi xanh, đôi khi đỏ dù code không đổi. Một lần bấm giờ thủ công chỉ cho ta một kết quả dưới tải máy tại thời điểm ấy; nó khó lặp lại đủ chính xác để làm bằng chứng. Tương tự, nếu goroutine nền cập nhật kết quả, `time.Sleep(10 * time.Millisecond)` chỉ đoán rằng nó đã chạy xong. Máy bận hoặc scheduler khác đi là test có thể đọc trạng thái quá sớm. Khi có thể, hãy đồng bộ bằng channel, WaitGroup hoặc điều kiện hoàn tất thực sự; nếu cần timeout, dùng timeout để test không treo vô hạn, không để timeout biến thành điều kiện thành công.

Trong ví dụ của Martin, một lệnh lên lịch phải chạy `Command` sau một số mili giây. Trước kia, ông gõ phím để lên lịch từng ký tự, chờ năm giây rồi nghe/nhìn lại giai điệu; đó là một chương trình driver kiểm tra bằng tay mà ông vứt đi sau khi trình diễn. Thay vì tiếp tục đợi thật năm giây, ông thay các lời gọi thời gian của OS bằng một test double. Test đặt một cờ khi lệnh chạy, tiến đồng hồ giả từ 0 lên trước hạn rồi tới đúng hạn, và kiểm tra cờ chỉ đổi khi đến thời điểm đã hẹn. Cách đó biến thời gian thành input điều khiển được: test không phụ thuộc tải máy và không phải ngủ một khoảng ước lượng.

Trong Go, có thể truyền một clock/timer interface nhỏ vào service hoặc scheduler cần nó, rồi dùng implementation giả chỉ trong test. Nếu công việc phải hoàn tất trước thời hạn 5 giây, test có thể kiểm tra rằng sau 4 giây cờ vẫn `false`, sau 1 giây nữa cờ thành `true`. Đây là mô hình hóa logic hạn giờ; nó không đo tốc độ timer thật của OS. Đừng tạo abstraction cho mọi lần gọi `time.Now`; chỉ cần ranh giới này khi thời gian là một phần của hành vi cần kiểm tra hoặc điều khiển.

Nếu chỉ có thể quan sát trạng thái eventual, retry có khoảng nghỉ và deadline rõ có thể phù hợp. Nhưng nếu một channel báo hoàn tất được thiết kế tự nhiên hơn, hãy dùng channel: nó đánh thức test đúng lúc và kiểm tra đúng sự kiện. Khi test giao tiếp với goroutine, cũng phải bảo đảm goroutine có thể thoát khi test kết thúc; nếu không, bài test có thể để lại công việc chạy nền làm nhiễu các ca tiếp theo.

Code dùng `time.Now()` trực tiếp khó kiểm tra tại đúng ranh giới. Có hai cách phổ biến: truyền một thời điểm/cutoff cụ thể vào hàm nếu đó là dữ liệu đầu vào của phép tính; hoặc đưa clock vào dependency khi đối tượng cần đọc thời gian ở nhiều nơi. Một biến global có thể thay `time.Now` trông ngắn, nhưng làm test chia sẻ trạng thái và khó chạy song song. Chỉ thêm abstraction clock khi nó làm rõ hành vi cần điều khiển.

## 8. Dùng `httptest` và `iotest` ở đúng ranh giới

Với HTTP handler, `httptest.NewRequest` tạo request và `httptest.NewRecorder` ghi response. Ta có thể kiểm tra status, header và body bằng cách gọi handler trực tiếp. Test đó không đi qua mạng hay HTTP transport; nó trả lời câu hỏi về handler. Để kiểm tra client gửi request ra sao và đọc response thế nào, dựng server từ `httptest` và gọi client thật đến URL của server. Gọi `Close` khi xong; có thể gắn việc dọn dẹp vào `t.Cleanup`.

Trong Go 1.27, `httptest.NewTestServer` tạo server dùng mạng in-memory mặc định; `NewServer` tạo server loopback truyền thống. Chọn API dựa trên phiên bản Go của dự án và điều muốn kiểm tra. API này không tự kiểm tra database hoặc dịch vụ bên thứ ba. Xem [tài liệu `net/http/httptest`](https://pkg.go.dev/net/http/httptest) trước khi dựa vào chi tiết phụ thuộc phiên bản.

Với code đọc/ghi `io.Reader` hoặc `io.Writer`, package `testing/iotest` cung cấp các nguồn dữ liệu nhỏ có hành vi đặc biệt. `iotest.TestReader` kiểm tra nội dung và cách reader xử lý các kích thước đọc khác nhau; `ErrReader`, `OneByteReader`, `HalfReader`, `TimeoutReader` và `TruncateWriter` giúp đặt lỗi hoặc partial I/O vào đúng vị trí. Nhờ vậy, test có thể hỏi “reader của ta có tuân thủ hợp đồng khi chỉ trả một byte hoặc gặp lỗi không?” thay vì dựa vào file hay network thật. Bài [Reader, Writer và vòng đời tài nguyên](/vi/notes/go/io-readers-writers-and-resource-lifetimes/) giải thích rõ từng wrapper và hợp đồng `Read`. Xem [tài liệu `testing/iotest`](https://pkg.go.dev/testing/iotest).

## 9. Race detector, benchmark và coverage trả lời câu hỏi khác nhau

`go test -race ./...` chạy test với race detector. Công cụ chèn theo dõi để tìm data race xuất hiện lúc chương trình chạy. Báo cáo nêu các truy cập xung đột, vị trí file/dòng và stack trace của những goroutine liên quan; stack nơi goroutine được tạo giúp lần ngược ai đã khởi chạy công việc đó. Đây là manh mối để tìm cả hai phía của lỗi, không phải báo cáo về mọi lịch chạy có thể xảy ra.

Detector chỉ thấy đường đi thực sự được thực thi; nếu test không làm hai goroutine chạm vào đoạn code lỗi, nó có thể không phát hiện race. Chạy lặp hoặc dùng workload thực tế có thể làm tăng cơ hội gặp một lịch chạy khác, nhưng không bảo đảm mọi lịch đã được thử. Sách giải thích việc theo dõi quan hệ xảy ra-trước bằng vector clock: mô hình này theo dõi thứ tự do đồng bộ hóa tạo ra, không phải so sánh giờ trên đồng hồ. Chi tiết đó giúp hiểu vì sao detector phân biệt truy cập có thứ tự với truy cập đồng thời; nó không biến kết quả sạch thành chứng minh chương trình đúng. Chi phí thời gian/bộ nhớ cao hơn và hỗ trợ nền tảng có giới hạn. Phần [race detector và concurrency](/vi/notes/go/testing-time-concurrency-and-cancellation/) giải thích cách đọc stack trace, giới hạn lịch chạy, chi phí và thời điểm dùng công cụ. Tài liệu chính thức mô tả phạm vi và định dạng báo cáo ở [Data Race Detector](https://go.dev/doc/articles/race_detector).

**Benchmark** hỏi code tốn bao nhiêu thời gian hoặc cấp phát dưới một workload xác định. Nó không chứng minh output đúng. Ví dụ trong *100 Go Mistakes* dùng vòng `b.N`; Go tự tăng số vòng để tiến gần `-benchtime` (mặc định một giây). Với kiểu đó, `b.ResetTimer` sau setup đặt lại thời gian đã trôi và bộ đếm allocation; `b.StopTimer`/`b.StartTimer` tạm dừng rồi chạy lại timer quanh phần chuẩn bị bị loại khỏi phép đo. Timer dừng không dừng vòng lặp. Một result sink có thể ngăn compiler loại bỏ phép tính không tạo ra kết quả được quan sát. Tài liệu Go hiện khuyên benchmark mới ưu tiên `b.Loop()`, có từ Go 1.24. Viết đúng dạng `for b.Loop() { ... }`: setup trước vòng và cleanup sau vòng không nằm trong thời gian đo; các lời gọi hàm, đối số, giá trị trả về và biến được gán trong thân vòng được giữ sống để compiler không tối ưu mất cả thân vòng. Cơ chế này không bảo đảm benchmark mô phỏng production. Đừng điều khiển thêm vòng `b.N` trong cùng benchmark. Với toolchain cũ hơn, tiếp tục dùng `b.N`. Để so sánh trước–sau, `benchstat` tổng hợp thống kê từ các lần chạy lặp; tài liệu công cụ khuyên thu ít nhất 10 lần cho mỗi phiên bản. “Có ý nghĩa thống kê” không đồng nghĩa mức cải thiện lớn. Nếu input được tạo một lần rồi dùng lại, cache CPU có thể khiến ta đo trường hợp “dữ liệu vừa được dùng” thay vì workload mới. Hãy nói rõ setup nào được tính, dữ liệu nào được tái sử dụng và môi trường đo. Phần [benchmark và cách đo](/vi/notes/go/benchmarking-and-measuring-real-work/) trình bày ví dụ chi tiết. Xem [testing.B.Loop](https://pkg.go.dev/testing#B.Loop), [testing.B.ResetTimer](https://pkg.go.dev/testing#B.ResetTimer), [Go 1.24 Release Notes](https://go.dev/doc/go1.24), và [benchstat](https://pkg.go.dev/golang.org/x/perf/cmd/benchstat).

**Code coverage** như `go test -coverprofile=coverage.out ./...` cho biết phần code nào đã chạy qua trong bộ test; `go tool cover -html=coverage.out` giúp xem các vùng ấy. Mặc định, mỗi test chỉ instrument package đang được test. Nếu code của package `foo` chỉ được gọi bởi test trong `bar`, ta có thể mở rộng phạm vi bằng `go test -coverpkg=./... -coverprofile=coverage.out ./...`. `-coverpkg` quyết định package nào được instrument để đưa vào báo cáo; nó không làm test kiểm tra thêm hành vi. Coverage không cho biết assertion có đúng không: một test có thể chạy qua dòng code nhưng chẳng kiểm tra hành vi quan trọng. 100% coverage không có nghĩa ứng dụng không lỗi. Hãy xem coverage như bản đồ câu hỏi còn bỏ ngỏ, không phải điểm chất lượng. Xem [`go test` coverage flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags).

Khi lỗi nằm trong parser hoặc xử lý input có nhiều dạng, **fuzz test** hiện đại của Go có thể chạy một target với input sinh từ seed corpus và lưu lại input gây lỗi. Fuzzing bổ sung ví dụ mà ta chưa nghĩ đến; nó vẫn cần invariant hoặc oracle có ý nghĩa, và không thay thế test nghiệp vụ có chủ đích. [Go Fuzzing](https://go.dev/doc/security/fuzz/) mô tả cách seed corpus và target hoạt động.

## 10. Giữ fixture gọn và bằng chứng có thể lặp lại

Test trong package `orders` có thể đọc identifier không export và kiểm tra invariant nội bộ. Test trong `orders_test` chỉ thấy API export, nên buộc ví dụ nhìn từ phía người dùng package. Cả hai góc nhìn đều hữu ích: dùng test ngoài package cho hành vi public, test cùng package khi chi tiết nội bộ là nơi có thuật toán hoặc invariant khó kiểm tra từ bên ngoài. Không cần biến mọi test thành black-box để được “đúng”.

Test helper nên giảm setup lặp mà vẫn để hành vi chính lộ rõ. Với helper chỉ dùng trong test, ta có thể truyền `*testing.T` để helper gọi `t.Fatal` khi không tạo được fixture — lúc đó test hiện tại dừng thay vì tiếp tục với dữ liệu không hợp lệ. Nếu caller cần tự quyết định cách xử lý lỗi, hãy trả `error` như một hàm Go thông thường. Gọi `t.Helper()` để vị trí báo lỗi trỏ về dòng gọi helper trong test; helper dùng `t.Fatal` phải chạy trên goroutine thực thi test, vì `Fatal` kết thúc chính goroutine đó.

Nếu tạo server, file tạm hay database cho một test, `t.Cleanup` gắn việc dọn vào lifetime của test. Callback chạy sau khi test cùng các subtest hoàn tất; nhiều callback chạy theo thứ tự ngược lúc đăng ký, giống `defer`. Điều này hữu ích khi helper tạo tài nguyên và trả nó cho test, vì cleanup không bị chạy sớm lúc helper trả về. Setup toàn package có thể đặt trong `TestMain`, nhưng chỉ dùng khi tài nguyên thật sự được chia sẻ giữa các test. `TestMain` bao quanh một lần chạy cả package: setup, gọi `m.Run()` để chạy suite, teardown, rồi truyền mã thoát cho `os.Exit`. Nếu tự gọi `os.Exit`, hãy teardown trước đó vì `os.Exit` kết thúc process mà không chạy các hàm `defer`. Trong Go hiện hành, nếu `TestMain` trả về, wrapper do `go test` sinh ra sẽ dùng mã trả về từ `m.Run()` để thoát; `TestMain` là primitive cấp thấp và thường không cần cho setup thông thường. Nếu mỗi ca có thể tự sở hữu và dọn dependency, setup cục bộ dễ cô lập hơn. Xem [`testing.T.Cleanup`](https://pkg.go.dev/testing@go1.27.4#T.Cleanup), [`testing.T.Helper`](https://pkg.go.dev/testing@go1.27.4#T.Helper), [quy ước `TestMain`](https://pkg.go.dev/testing@go1.27.4#hdr-Main), cùng [`os.Exit`](https://pkg.go.dev/os@go1.27.4#Exit).

Nhìn lại Chương 11, các cờ chạy test giúp chọn và xáo trộn ca; đồng bộ hóa và clock giả làm test thời gian ổn định hơn; `httptest` và `iotest` đưa ranh giới HTTP/I/O vào kiểm soát; benchmark đo chi phí; coverage chỉ bản đồ code đã chạy; test từ package ngoài, helper và cleanup giúp kiểm tra, duy trì hợp đồng rõ hơn. Những công cụ ấy chỉ tạo bằng chứng khi test kiểm tra hành vi có ý nghĩa và được chạy trong quy trình thật của dự án.

### Từ chứng minh hình thức đến bằng chứng chạy được

Chương 30 bắt đầu bằng một mục tiêu rất mạnh: chứng minh chương trình đúng. Tác giả nhắc lại cách Dijkstra tiếp cận bài toán: có thể liệt kê các bước tuần tự và các nhánh để lập luận về từng đường đi; dùng quy nạp để lập luận về vòng lặp; rồi dùng trừu tượng hóa để chia chương trình thành những phần đủ nhỏ cho việc chứng minh. Ví dụ số dư trong sách đi qua một chương trình Java, một lập luận viết tay và một phiên bản Fortran cũ. Chúng cho thấy một vòng lặp nhỏ cũng cần những giả định và bước suy luận cẩn thận; mục đích ở đây là minh họa cách lập luận, không phải đề xuất chép nguyên các listing đó vào ứng dụng Go.

Dijkstra không cho rằng mọi chương trình thực tế đều cần chứng minh hình thức cho từng vòng lặp. Theo đoạn trích được dẫn trong sách, ông xem việc đòi chứng minh như vậy là bất khả thi với các chương trình có kích thước hữu ích. Ông từng hình dung một thư viện định lý có thể tái sử dụng như các định lý của Euclid; tác giả cho rằng quy mô và độ phong phú của phần mềm hiện đại khiến một thư viện bao quát như thế khó trở thành công cụ thường ngày. Đây là cách chương trình bày lịch sử và quan điểm của tác giả, không phải kết luận rằng chứng minh hình thức vô ích: nó vẫn có giá trị trong những miền mà chi phí và mức bảo đảm cần thiết biện minh cho nó.

### Cấu trúc điều khiển giúp lần theo lập luận

Từ giấc mơ chứng minh toàn bộ chương trình, chương chuyển sang một điều có thể áp dụng rộng hơn: viết luồng điều khiển sao cho con người lần theo được. Ba khối cơ bản là **tuần tự** (làm bước này rồi đến bước kia), **lựa chọn** (`if`, `else`, `switch`) và **lặp** (`for`, `while`). Theo định lý Böhm–Jacopini mà sách dẫn, các khối này đủ để biểu diễn chương trình tổng quát. Vì vậy, cấu trúc rõ ràng có thể thay thế nhiều lối nhảy tùy ý bằng những đoạn có ranh giới dễ đọc hơn.

Ví dụ Fortran trong chương dùng `GOTO` để tính số dư. Vấn đề tác giả nêu không chỉ là cú pháp cũ: khi luồng có thể nhảy vào giữa hoặc thoát khỏi một đoạn, người đọc khó xác định đoạn đó bắt đầu ở đâu, trạng thái nào có thể đi tới, và lập luận về vòng lặp phải bao quát những đường đi nào. Một đoạn có một điểm vào và một điểm ra giúp cô lập phần cần xét, đặc biệt khi lập luận bằng quy nạp về vòng lặp. Đây là lợi ích cho khả năng đọc và suy luận; không nên hiểu thành quy tắc tuyệt đối rằng cứ có `GOTO` là chương trình không thể kiểm thử, hay cứ dùng `if`/`for` là chương trình đã đúng. Cấu trúc tốt làm cho câu hỏi đúng đắn dễ đặt và kiểm tra hơn, nhưng không tự trả lời câu hỏi ấy.

### Phân rã chức năng và TDD

**Phân rã chức năng** bắt đầu từ việc chương trình cần làm, rồi lặp lại thao tác chia nhiệm vụ lớn thành những phần nhỏ hơn, mỗi phần có thể hiểu và xem xét riêng. Chương đặt cách làm này trong cuộc chuyển dịch sang lập trình có cấu trúc và nhắc đến các công trình về phân tích chức năng của Yourdon, Constantine, DeMarco và Page-Jones. Kích thước nhỏ có ích khi mỗi phần vẫn diễn đạt một trách nhiệm có ý nghĩa; chia vụn tùy tiện chỉ chuyển độ phức tạp sang nhiều tên hàm và ranh giới khó hiểu.

Tác giả đặt vòng lặp TDD **đỏ → xanh → tái cấu trúc** vào cùng mạch lập luận: trước tiên viết một test nhỏ cho hành vi chưa có, làm cho nó qua, rồi cải thiện cấu trúc khi test vẫn bảo vệ hành vi. Vì phải chọn một hành vi cụ thể cho từng bước, TDD có thể thúc đẩy việc phân rã thành các phần nhỏ, có thể kiểm tra; phần tái cấu trúc giúp giữ chương trình có cấu trúc khi các bước được nối lại. Tác giả gọi các chương trình có cấu trúc là *provable* và đi xa hơn khi cho rằng hệ thống được ghép từ những phần có cấu trúc, phát triển bằng TDD cũng có thể được chứng minh; ông nối ý này với nhận định rằng nếu không thể lập luận về chương trình thì cũng không thể kiểm thử nó đúng cách. Đây là lập luận và cách dùng từ của chương, không phải bảo đảm toán học do riêng quy trình TDD tạo ra. TDD không tự bảo đảm cách chia hàm đúng, test không bỏ sót điều kiện quan trọng, hoặc toàn hệ thống đã được chứng minh hình thức.

### “Repeatable proof” là bằng chứng thực nghiệm

Sau khi trình bày khát vọng chứng minh hình thức và cấu trúc hỗ trợ suy luận, tác giả quay lại lời thề của chương: **nhanh, chắc và lặp lại được**. Ông gọi một bộ test thỏa các điều này là *repeatable proof*. Từ “proof” là cách nói của tác giả về bằng chứng thực nghiệm có thể chạy lại, không phải chứng minh toán học cho mọi đầu vào. Tác giả không đồng ý với cách hiểu rằng test chỉ có thể chứng minh chương trình sai: theo quan điểm ông trình bày, các test giống những thí nghiệm khoa học, có thể làm một giả thuyết đáng tin hơn trong phạm vi đã quan sát. So sánh đó giúp hiểu vai trò của test, nhưng không biến test thành chứng minh đầy đủ hay bảo đảm rằng giả thuyết đúng ngoài các điều kiện đã thử.

**Nhanh** nghĩa là bộ test cho phản hồi trong vài phút thay vì hàng giờ, để lập trình viên có thể chạy thường xuyên. Chú thích của tác giả mượn câu nói của James T. Kirk trong *Star Trek II: The Wrath of Khan* để nhấn mạnh yêu cầu này. **Chắc** là tác giả muốn kết quả xanh đem lại đủ tự tin để phát hành; trong thực tế, mức tự tin đó chỉ có ý nghĩa nếu bộ test có oracle đúng, bao phủ các hành vi quan trọng, chạy trên môi trường phù hợp và đi cùng những kiểm tra phát hành cần thiết. Test xanh không bảo đảm mọi input, lịch chạy đồng thời hay dependency bên ngoài đều an toàn. **Lặp lại được** nghĩa là người khác cũng có thể chạy cùng bộ test vào lúc khác và nhận kết quả rõ ràng, ổn định, có thể phân biệt đạt với không đạt. Bộ test vì vậy cần đủ nhanh và dễ dùng để nhóm chạy nhiều lần trong ngày, không phụ thuộc vào một chuỗi thao tác bí mật chỉ tác giả test biết.

Theo chương, lập trình viên có trách nhiệm đưa ra bằng chứng đó cho khách hàng, người sử dụng lao động, đồng đội, chuyên viên phân tích nghiệp vụ, người kiểm thử, quản lý dự án và chính mình. Nghĩa vụ này không phải là chứng minh hình thức theo cách Dijkstra mong muốn; nó là một bộ thử nghiệm khoa học, có thể lặp lại, kiểm tra những hành vi được yêu cầu và báo kết quả rõ trong thời gian ngắn. Câu hỏi hữu ích trước khi tin vào một lần chạy xanh là: hành vi nào đã được mô hình hóa, oracle nào quyết định đúng/sai, điều kiện nào chưa được thử, và người khác có thể chạy lại kết quả này không?

### Tự kiểm tra

Giả sử ai đó xóa bước `Hold` nhưng vẫn gọi `Charge` và trả về `OrderPaid`. Test nào phải đỏ?

**Đáp án:** `TestOutOfStockDoesNotCharge` phải đỏ. Fake kho được cấu hình để trả `ErrOutOfStock`; test kỳ vọng use case truyền lỗi đó ra và không gọi cổng thanh toán. Nếu logic bỏ qua kết quả giữ hàng rồi vẫn đi tới thanh toán, hành vi quan sát được đổi, nên test phải phát hiện. Nếu test vẫn xanh, assertion hoặc đường đi đang kiểm tra chưa chạm vào rule cần bảo vệ.

**Nguồn đã đọc:** *Learning Test-Driven Development*, lời nói đầu của Konstantin Läufer (PDF tr.13–14) — được trình bày như góc nhìn về mối nối giữa testability, quy trình và kiến trúc — và Preface của Siddiqui (tr.15–16) về quy tắc TDD cùng giới hạn của chúng. Chương 6, tr.111–120 (R0105 và R0113), được kiểm tra theo từng trang: tr.111 có Bảng 6-1; tr.112 ghi phần assertion bị xóa và sự mơ hồ khi runner im lặng; tr.113–118 trình bày vòng kiểm tra runner, discovery bằng tên method, output và xử lý assertion error; tr.119–120 là checkpoint/tổng kết. JavaScript loader ở tr.107–110 bị loại khỏi phạm vi Go. Phần *Introduction and Setup* (tr.33–40) hướng dẫn môi trường và công cụ, tr.41 là trang mở đầu *Getting Started* và tr.42 để trắng; Chương 1 bắt đầu ở tr.43. Các trang này không dạy vòng TDD. *Clean Code, Second Edition*, chương 14 “Testing Disciplines”, PDF tr.328–339, và phụ lục APP19, tr.636–640 về bất đồng TDD–bundling; chương 16 “Acceptance Testing” (tr.350–354), chương 30 “Repeatable Proof” (tr.552–559); *100 Go Mistakes and How to Avoid Them*, chương 11 “Testing”, các mục #82–#90 (PDF tr.282–318). Tài liệu chính thức [Go 1.27.4 `testing`](https://pkg.go.dev/testing@go1.27.4#T.Run), [`go test` flags](https://pkg.go.dev/cmd/go@go1.27.4#hdr-Testing_flags), và [`os.Exit`](https://pkg.go.dev/os@go1.27.4#Exit) đối chiếu `t.Run`, `t.Cleanup`, `t.Helper`, `TestMain`, coverage scope, chọn subtest bằng `-run`, shuffle/seed replay và việc `os.Exit` không chạy defer; [Go 1.22 Release Notes](https://go.dev/doc/go1.22) xác nhận semantics biến vòng lặp theo module language version.

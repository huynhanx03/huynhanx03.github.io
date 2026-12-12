---
title: "TCP state: half-close, simultaneous open và reset"
category: "Network"
tags: ["network", "tcp", "state machine", "rst"]
description: "Đi qua các transition ít gặp, incoming queue, half-open state và ý nghĩa của RST/TIME_WAIT."
updated: 2026-10-29
translationKey: "network/tcp-state-edge-cases"
---

TCP state machine gồm nhiều trạng thái vì hai hướng stream có thể đóng riêng, handshake có timeout và packet có thể tới trễ. Chỉ nhớ “SYN rồi ACK, sau đó FIN” chưa đủ để debug server thực tế.

## Half-close

Sau khi một bên gửi FIN, nó báo không còn dữ liệu theo hướng gửi. Nó vẫn có thể nhận bytes từ peer tới khi hướng kia đóng. Ứng dụng có thể dùng `shutdown(SHUT_WR)` rồi tiếp tục đọc response; đóng toàn socket quá sớm có thể làm mất dữ liệu logic.

## Simultaneous open/close

Hai endpoint có thể cùng gửi SYN trong một số protocol workflow, hoặc cùng bắt đầu đóng. State machine có transition cho các trường hợp này; không nên giả định client luôn active opener và server luôn passive listener.

## RST và half-open connection

RST báo rằng TCP không tiếp tục connection theo trạng thái hiện tại, nhưng receiver vẫn phải kiểm tra segment theo state và sequence number trước khi chấp nhận reset. Vì thế, thấy bit RST trong capture chưa đủ kết luận ứng dụng đã chủ động abort; kernel có thể tạo reset khi không có listener hoặc connection state phù hợp, và middlebox cũng có thể tạo nó. Sau khi một RST hợp lệ được chấp nhận, transition phụ thuộc state của TCP.

Nếu host restart, peer có thể còn giữ state cũ và gửi segment vào endpoint không còn connection tương ứng. Đây là một dạng half-open connection. TCP thường phát hiện qua retransmission và timeout, không phát hiện tức thì mọi lần host hoặc đường truyền biến mất.

## TIME_WAIT, tái dùng tuple và TWA

Endpoint active-close thường giữ TIME_WAIT sau ACK cuối. Mô hình state machine kinh điển mô tả khoảng này là `2 × MSL`, trong đó MSL (*Maximum Segment Lifetime*) là giới hạn tuổi tối đa của một segment; thời hạn thực tế phụ thuộc TCP stack. State giữ endpoint đủ lâu để ACK lại FIN bị gửi lặp và giảm nguy cơ segment cũ của incarnation trước bị nhầm vào connection mới cùng 4-tuple (hai địa chỉ IP và hai port của hai đầu).

Một edge case cho thấy vì sao state ấy còn cần sau khi payload cũ đã bị loại:

1. Segment cũ tới endpoint A khi A đang ở TIME_WAIT. A không nhận segment đó như dữ liệu mới và gửi ACK thể hiện vị trí sequence kế tiếp A sẽ gửi và byte kế tiếp A đang chờ nhận.
2. Peer B đã xóa connection cũ, nên ACK này không khớp state nào của B. B trả RST.
3. Nếu A chấp nhận RST rồi xóa TIME_WAIT sớm, tuple có thể được dùng lại khi segment cũ vẫn còn khả năng xuất hiện. Chuỗi này gọi là **TIME-WAIT Assassination (TWA)**.

[RFC 1337](https://www.rfc-editor.org/rfc/rfc1337.html) mô tả nguy cơ và đề xuất bỏ qua RST trong TIME_WAIT; đây là memo thông tin, không phải TCP standard. [RFC 9293 §3.10.7](https://www.rfc-editor.org/rfc/rfc9293.html#section-3.10.7) mô tả event processing nền, còn cách xử lý thực tế phụ thuộc implementation. PAWS (*Protection Against Wrapped Sequences*) dùng timestamp để nhận ra một số segment cũ, nhưng không ngăn mọi trường hợp TWA, chẳng hạn khi segment cũ và timestamp hiện tại rơi trong cùng một nhịp clock. Xem [bài về TCP timestamp và PAWS](/vi/notes/network/tcp-options-mss-window-scaling/), [trace RST chi tiết](/vi/notes/network/tcp-fin-time-wait-and-reset/) và [cách TCP phân biệt incarnation cũ/mới](/vi/notes/network/tcp-connection-state-machine/).

Không gộp việc **bind lại port** với việc **tái dùng an toàn 4-tuple**. `SO_REUSEADDR` thay đổi một số quy tắc bind cục bộ; nó không tự xóa bảo vệ sequence space. TCP stack có thể chấp nhận SYN mới trước khi TIME_WAIT hết khi điều kiện sequence number hoặc timestamp cho phép, nhưng đó là cơ chế TCP riêng. Xem bảng phân biệt và ví dụ RFC 6191 trong [bài state machine](/vi/notes/network/tcp-connection-state-machine/).

## TIME_WAIT và incoming backlog

Listener có thể có queue cho handshake đang xử lý và queue connection đã established chờ `accept`; giới hạn và tên backlog tùy kernel. Queue đầy có thể làm SYN drop hoặc connection bị trì hoãn, nhưng tăng backlog không xử lý capacity sustained.

## Tóm tắt

- FIN đóng một hướng; half-close cho phép bên kia còn gửi.
- Simultaneous open/close có state transition hợp lệ.
- RST khác FIN: reset cần qua kiểm tra theo state và không phải đóng graceful.
- TIME_WAIT giữ state để ACK lại FIN bị gửi lặp và bảo vệ tuple; reset từ peer có thể dẫn tới TWA trên implementation chấp nhận nó.
- Backlog là queue kernel, không phải giới hạn worker/connection tổng.

## Tự kiểm tra

**Sau FIN, socket không thể nhận thêm byte?** Có thể còn nhận theo hướng ngược.

**RST luôn phát ra từ ứng dụng?** Có thể do kernel/middlebox.

**A đang TIME_WAIT nhận segment cũ, gửi ACK, rồi nhận RST từ B. Vì sao RST có thể gây hại dù dữ liệu cũ đã bị loại?** Nếu implementation xóa TIME_WAIT theo RST ấy, nó kết thúc bảo vệ tuple sớm; đó là cơ chế TWA RFC 1337 phân tích.

**Backlog đầy luôn nghĩa process đang dùng hết worker?** Có thể là accept/handshake queue, cần xem cụ thể.

## Đọc tiếp

Đọc [TIME_WAIT và reset](/vi/notes/network/tcp-fin-time-wait-and-reset/), [TCP state machine và tái dùng tuple](/vi/notes/network/tcp-connection-state-machine/), rồi xem [timeout/retransmission](/vi/notes/network/tcp-rtt-estimation-rto/) để hiểu cách TCP tiến triển khi ACK mất hoặc trễ.

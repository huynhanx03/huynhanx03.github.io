---
title: "UDP-Lite và checksum bao phủ một phần"
category: "Network"
tags: ["network", "udp", "checksum", "transport"]
description: "Theo dõi vùng nhạy lỗi và vùng có thể chịu lỗi trong UDP-Lite, cùng những điều kiện khiến kỹ thuật này hữu ích."
sources:
  - title: "The Lightweight User Datagram Protocol (UDP-Lite, RFC 3828)"
    url: "https://www.rfc-editor.org/rfc/rfc3828.html"
  - title: "Transport Options for UDP (RFC 9868)"
    url: "https://www.rfc-editor.org/rfc/rfc9868.html"
updated: 2026-10-28
translationKey: "network/udp-lite-partial-checksum"
---

Với UDP thông thường, checksum bảo vệ toàn bộ datagram hoặc trong một số trường hợp IPv4 có thể bị bỏ qua. Có ứng dụng thích nhận một message còn dùng được dù một phần payload bị lỗi hơn là bỏ cả message. UDP-Lite cho ứng dụng chọn ranh giới giữa vùng phải được kiểm tra và vùng mà ứng dụng có thể tự xử lý lỗi.

Đây là transport riêng, không phải một chế độ tương thích tự động của socket UDP.

## Trường Checksum Coverage thay đổi cách đọc header

UDP-Lite giữ header dài 8 byte và hai port giống UDP, nhưng thay trường **Length** bằng **Checksum Coverage**. IP cung cấp tổng độ dài packet; trường này cho biết checksum bao phủ bao nhiêu byte tính từ đầu header UDP-Lite.

| Checksum Coverage | Phần được checksum bảo vệ |
| ---: | --- |
| `0` | Toàn bộ UDP-Lite datagram. Đây là giá trị biểu thị full coverage. |
| `1` đến `7` | Không hợp lệ; receiver phải loại packet vì header dài 8 byte luôn cần được bảo vệ. |
| `8` | Chỉ header UDP-Lite; payload không nằm trong phần checksum bảo vệ. |
| `9` đến độ dài packet | Header và số byte payload tương ứng; phần đuôi còn lại nằm ngoài coverage. |
| Lớn hơn độ dài IP payload | Không hợp lệ; receiver loại packet. |

Checksum vẫn bao gồm pseudo-header địa chỉ IP. Nếu checksum tính ra `0x0000`, giá trị truyền là `0xffff`; UDP-Lite không dùng giá trị zero để biểu thị “bỏ checksum”. Ngay cả khi ứng dụng muốn bỏ bảo vệ payload, coverage tối thiểu là 8 để bảo vệ header, port và chính trường coverage.

## Theo dõi một datagram có vùng chịu lỗi

Giả sử media datagram dài 1.000 byte gồm header UDP-Lite 8 byte, 112 byte đầu payload chứa timestamp, loại frame và dữ liệu điều khiển, còn 880 byte sau là phần mẫu media mà codec có thể che lỗi. Sender đặt coverage bằng `120`:

```text
8 byte header + 112 byte payload đầu = 120 byte được checksum bảo vệ
880 byte payload cuối = không được checksum UDP-Lite bảo vệ
```

Nếu lỗi bit nằm trong 120 byte đầu, checksum không khớp và receiver loại datagram. Nếu lỗi chỉ nằm trong 880 byte cuối, checksum UDP-Lite vẫn có thể hợp lệ và packet được giao lên ứng dụng. Codec có thể che một phần lỗi hoặc quyết định bỏ frame; UDP-Lite không biết nội dung nào quan trọng và không sửa dữ liệu.

Receiver cũng cần chính sách tương ứng. API nên cho ứng dụng biết coverage thực tế hoặc cho phép ứng dụng từ chối packet được bảo vệ ít hơn mức tối thiểu nó chấp nhận. Một sender không thể tự giả định receiver muốn nhận byte lỗi chỉ vì chính sender chọn coverage thấp.

## Vì sao checksum một phần chưa đủ?

Ethernet và nhiều link khác thường dùng CRC để loại frame bị hỏng trước khi IP nhìn thấy chúng. Nếu mọi link trên đường đều loại bất kỳ frame hỏng nào, dữ liệu bị lỗi sẽ không bao giờ tới UDP-Lite; khi đó phần coverage thấp không mang lại lợi ích so với UDP. UDP-Lite hữu ích nhất trên đường có link hỗ trợ error detection một phần, cho phép lỗi trong vùng insensitive đi tiếp nhưng vẫn bảo vệ vùng sensitive. Link vẫn phải bảo vệ IP header và vùng cần được kiểm tra.

Ứng dụng phải hiểu cách codec hoặc định dạng payload phản ứng với lỗi. Nó không được giả định byte ngoài coverage là đúng; checksum không bảo vệ chúng. Không nên đặt trường điều khiển, length, offset hoặc dữ liệu xác thực ở vùng không được bảo vệ trừ khi một cơ chế khác bao phủ chúng.

Partial checksum cũng có thể xung đột với integrity cryptographic bao phủ toàn payload: nếu link làm thay đổi byte mà MAC/AEAD bảo vệ, kiểm tra bảo mật sẽ thất bại. Mã hóa thường còn khuếch đại ảnh hưởng của bit lỗi. Chỉ dùng UDP-Lite khi cách mã hóa, codec và bảo vệ bảo mật được thiết kế để tương thích với lỗi mà ứng dụng cho phép.

## Vì sao không gửi UDP-Lite tới một UDP server thường?

UDP-Lite dùng IP protocol number / IPv6 Next Header `136`; UDP thông thường dùng `17`. Port number vẫn được dùng, nhưng IP phân loại transport trước khi socket tìm port. Vì thế firewall, NAT và socket API phải hỗ trợ UDP-Lite; một process chỉ bind UDP/port `5000` không tự nhận packet UDP-Lite gửi tới port đó.

API cần cho sender chọn coverage và cho receiver đọc hoặc giới hạn coverage chấp nhận. Các tùy chọn socket của Linux/BSD khác nhau; tên API cụ thể không nên xem như portable. UDP Options trong RFC 9868 cũng không phải UDP-Lite: phần mở rộng đó tiếp tục dùng protocol number của UDP, còn UDP-Lite thay ý nghĩa trường Length bằng Checksum Coverage.

## Tóm tắt

- UDP-Lite dùng header 8 byte: hai port, Checksum Coverage và checksum.
- Coverage `0` bảo vệ toàn datagram; giá trị từ `8` trở lên chỉ số byte đầu được checksum bảo vệ.
- Header luôn được bảo vệ; coverage `1–7` hoặc lớn hơn IP payload là không hợp lệ.
- Payload ngoài coverage có thể tới ứng dụng dù có lỗi bit; UDP-Lite không sửa lỗi.
- Muốn có lợi ích, đường truyền cần link hỗ trợ chuyển tiếp lỗi một phần; nếu link loại mọi frame hỏng thì UDP-Lite không khác nhiều so với UDP.
- UDP-Lite dùng protocol number `136`, nên cần hỗ trợ riêng ở endpoint, API và middlebox.

## Tự kiểm tra

**Coverage bằng `8` có nghĩa ứng dụng nhận một packet không có checksum?** Không. Checksum vẫn bảo vệ header UDP-Lite 8 byte và pseudo-header; chỉ payload nằm ngoài coverage.

**Codec có thể che lỗi ở vùng cuối, nhưng một Ethernet link loại frame ngay khi thấy lỗi CRC. UDP-Lite có giúp packet đó tới codec không?** Không. Link đã loại frame trước khi UDP-Lite xử lý; cần một link cho phép lỗi trong vùng insensitive tiếp tục đi lên.

**Coverage là `1.200` nhưng IP payload chỉ dài `1.000` byte. Receiver làm gì?** Loại packet; coverage không thể vượt độ dài payload IP thực tế.

## Đọc tiếp

Với UDP thông thường, checksum bao phủ toàn datagram khi được bật; xem [UDP checksum, pseudo-header và IPv6](/vi/notes/network/udp-checksum-and-ipv6/).

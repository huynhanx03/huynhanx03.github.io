---
title: "ICMP error message và rate limiting"
category: "Network"
tags: ["network", "icmp", "firewall", "diagnostics"]
description: "Đọc ICMP theo type/code, ghép quoted packet với flow gốc, hiểu rate limit, Redirect và chuyển đổi IPv4/IPv6."
updated: 2026-10-29
sources:
  - title: "Internet Control Message Protocol (RFC 792)"
    url: "https://www.rfc-editor.org/rfc/rfc792.html"
  - title: "Internet Control Message Protocol (ICMP) Parameters — IANA registry"
    url: "https://www.iana.org/assignments/icmp-parameters"
  - title: "Requirements for Internet Hosts — Communication Layers (RFC 1122)"
    url: "https://www.rfc-editor.org/rfc/rfc1122.html"
  - title: "Requirements for IP Version 4 Routers (RFC 1812)"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "Neighbor Discovery for IP version 6 (RFC 4861)"
    url: "https://www.rfc-editor.org/rfc/rfc4861.html"
  - title: "Internet Control Message Protocol (ICMPv6) (RFC 4443)"
    url: "https://www.rfc-editor.org/rfc/rfc4443.html"
  - title: "Extended ICMP to Support Multi-Part Messages (RFC 4884)"
    url: "https://www.rfc-editor.org/rfc/rfc4884.html"
  - title: "Recommendations for Filtering ICMPv6 Messages in Firewalls (RFC 4890)"
    url: "https://www.rfc-editor.org/rfc/rfc4890.html"
  - title: "ICMP Attacks against TCP (RFC 5927)"
    url: "https://www.rfc-editor.org/rfc/rfc5927.html"
  - title: "IP/ICMP Translation Algorithm (RFC 7915)"
    url: "https://www.rfc-editor.org/rfc/rfc7915.html"
  - title: "IPv6 Path MTU Discovery (RFC 8201)"
    url: "https://www.rfc-editor.org/rfc/rfc8201.html"
translationKey: "network/icmp-errors-and-rate-limits"
---

Khi IP không thể chuyển packet như dự định, ICMP có thể gửi một thông báo về nguồn. Để đọc đúng, cần trả lời ba câu hỏi: packet nào gây ra message, Type/Code nói gì, và thiết bị nhận message được phép suy ra điều gì từ nó?

## Đọc Type và Code theo đúng phiên bản

ICMPv4 nằm trong IPv4 với Protocol `1`; ICMPv6 nằm trong IPv6 với Next Header `58`. Message bắt đầu bằng Type, Code và checksum. Không tra một Code IPv4 trong bảng IPv6: cùng tên lỗi không có nghĩa là cùng số hay cùng cách xử lý.

ICMPv6 dành các Type nhỏ hơn `128` cho error message và Type từ `128` trở lên cho informational message. Quy ước ranh giới này không nên áp dụng máy móc cho mọi bảng ICMPv4. Những error thường gặp được tóm tắt dưới đây; bảng không liệt kê mọi code đã đăng ký.

| Tình huống | ICMPv4 | ICMPv6 | Cách hiểu |
| --- | --- | --- | --- |
| Không tìm thấy route | Destination Unreachable, type 3/code 0 | Destination Unreachable, type 1/code 0 | Thiết bị không có đường chuyển tiếp phù hợp. |
| Đích/host không tới được | Type 3, thường code 1 | Type 1, thường code 3 | Lý do có thể là phân giải neighbor hoặc trạng thái đích; không tự kết luận máy đã tắt. |
| Port UDP không có listener | Type 3/code 3 | Type 1/code 4 | Packet tới host nhưng không có ứng dụng nhận port đó, hoặc stack xử lý theo policy riêng. |
| Packet quá lớn để chuyển tiếp | Type 3/code 4, *Fragmentation Needed* | Packet Too Big, type 2/code 0 | Sender cần giảm packet size; xem [Path MTU Discovery](/vi/notes/network/path-mtu-discovery-black-hole/). |
| TTL/Hop Limit hết | Time Exceeded, type 11/code 0 | Time Exceeded, type 3/code 0 | Có thể do probe traceroute, nhưng cũng có thể do lỗi route/loop. |
| Hết thời gian ráp fragment | Time Exceeded, type 11/code 1 | Time Exceeded, type 3/code 1 | Node đích chưa nhận đủ các mảnh để ráp lại datagram trước khi bộ đếm thời gian hết. |
| Header không hợp lệ hoặc không hiểu | Parameter Problem, type 12 | Parameter Problem, type 4 | Pointer có thể chỉ vị trí field/header gây vấn đề; Code cụ thể phụ thuộc phiên bản. |

Hai mã Time Exceeded này kể hai sự việc khác nhau. **Code `0`** nói rằng TTL/Hop Limit đã về `0` khi packet đang được chuyển tiếp, nên node phát hiện việc đó bỏ packet. **Code `1`** nói rằng node đích đã nhận một số fragment nhưng còn thiếu mảnh; hết thời gian ráp, nó bỏ datagram chưa hoàn chỉnh và có thể báo lỗi về nguồn theo [RFC 792 §3.2](https://www.rfc-editor.org/rfc/rfc792.html#section-3.2) hoặc [RFC 4443 §3.3](https://www.rfc-editor.org/rfc/rfc4443.html#section-3.3). Vì ICMP có thể bị lọc, giới hạn tốc độ hoặc chính message cũng bị mất, không thấy Code `1` không chứng minh rằng mọi fragment đã tới nơi.

Với ICMPv6 type `4`, Code `0` báo field header sai, Code `1` báo Next Header không được nhận diện, còn Code `2` báo IPv6 option không được nhận diện. Pointer chỉ byte trong packet gốc nơi phát hiện vấn đề. Nhờ đọc cả Code lẫn Pointer, ta phân biệt được header lỗi ở đâu thay vì chỉ biết “packet bị từ chối”.

ICMPv4 Type `12` dùng bộ Code khác. **Code `0`** nghĩa là Pointer chỉ octet trong IPv4 header nơi phát hiện lỗi. **Code `1`** được [IANA đăng ký](https://www.iana.org/assignments/icmp-parameters) cho trường hợp thiếu một option bắt buộc; đây là trường hợp chuyên biệt gắn với option có yêu cầu đó, không phải tên khác cho mọi option lạ. **Code `2`** nghĩa là độ dài không hợp lệ, chẳng hạn giá trị `IHL` hoặc `Total Length` sai. Khi dịch packet sang IPv6 theo [RFC 7915](https://www.rfc-editor.org/rfc/rfc7915.html), Code `0` và `2` có thể thành ICMPv6 Type `4` Code `0` nếu Pointer dịch được sang một byte IPv6 tương ứng; Code `1` không có ánh xạ tương ứng và bị bỏ. Vì vậy khi đọc lỗi qua translator, cần xem cả Code gốc lẫn khả năng biểu diễn field ở phiên bản IP còn lại; Type `12` tự nó chưa đủ để biết packet sẽ thành lỗi nào.

Port Unreachable là ví dụ hữu ích. Nếu host nhận UDP datagram tới port không có listener, kernel có thể phát ICMP error. Điều đó không bảo đảm ứng dụng gửi UDP sẽ nhận được lỗi bất đồng bộ: cách giao lỗi tới socket phụ thuộc API, cấu hình và hệ điều hành. Packet capture có thể thấy ICMP đến host trong khi chương trình vẫn chờ rồi timeout.

## Vì sao error chứa một phần packet gốc?

ICMP error thường chứa header IP của packet gây lỗi và phần đầu payload. Phần trích dẫn cho receiver biết message liên quan tới protocol nào và, nếu đủ byte, địa chỉ/port nào. Kernel dùng thông tin đó cùng trạng thái local để ghép error với socket hoặc flow; nó không phải một bản sao đầy đủ để ứng dụng đọc lại toàn bộ dữ liệu.

Hình minh họa trong sách cho một ICMPv4 Port Unreachable dài 52 byte, **chưa tính IPv4 header bên ngoài**: 4 byte đầu của ICMP, 4 byte dự trữ, 20 byte IPv4 header được trích dẫn, 8 byte UDP header và 16 byte đầu của yêu cầu TFTP (`4 + 4 + 20 + 8 + 16 = 52`). Tám byte UDP đã đủ để nhìn thấy cặp port của flow gây lỗi; phần TFTP giúp thấy đây là yêu cầu đọc file. Con số 52 chỉ thuộc packet ví dụ đó. Độ dài quote thực tế phụ thuộc message, kích thước packet gốc và implementation.

Với ICMPv6, error phải quote nhiều byte của packet gây lỗi nhất có thể mà không làm message vượt quá minimum IPv6 MTU. Packet Too Big còn có field MTU cho biết kích thước tối đa mà router báo trên next hop; phần quote giúp endpoint ghép PTB với packet vừa gửi. PTB là loại ICMPv6 riêng, không phải Destination Unreachable.

Một số loại error hỗ trợ ICMP extension theo [RFC 4884](https://www.rfc-editor.org/rfc/rfc4884.html), chẳng hạn Destination Unreachable và Time Exceeded. RFC này không định nghĩa extension cho ICMPv6 Packet Too Big vì message đó không có chỗ chứa length cần thiết. Khi extension có mặt, nó nằm sau quote: header 32 bit mang version, bit dự trữ và checksum; tiếp theo là một hay nhiều object. Mỗi object có length, class number, C-Type và payload, nên parser biết cấu trúc nào đang theo sau. RFC quy định length để phân định quote với extension; khi có extension, quote có ít nhất 128 byte và có padding theo căn chỉnh. Extension có thể mang interface hoặc dữ liệu next hop, nhưng vẫn là tùy chọn.

## Khi nào một node không được tạo ICMP error?

Nếu cứ trả error cho mọi packet lỗi, hai node có thể tạo vòng lặp error vô tận hoặc broadcast storm. Chuẩn vì vậy giới hạn trường hợp được phép phát message.

Với IPv4, router không tạo error để đáp lại một ICMP error khác; không phản hồi packet đi tới địa chỉ broadcast/multicast; không phản hồi fragment không đầu; và không phản hồi khi địa chỉ nguồn không xác định được một host duy nhất. Router cũng có thể rate-limit error.

Với IPv6, một ICMPv6 error không được tạo để đáp lại ICMPv6 error khác hoặc Redirect. Error cũng thường không được tạo cho packet multicast, link-layer multicast/broadcast, hoặc nguồn không xác định duy nhất một node. Có hai ngoại lệ multicast đáng nhớ: Packet Too Big vẫn có thể cần để PMTUD multicast hoạt động; Parameter Problem code 2 có thể báo một IPv6 option có action bits quy định gửi error kể cả tới nguồn của packet multicast. Đừng lấy quy tắc IPv4 rồi áp nguyên sang ICMPv6.

## Redirect đổi đường đi cho những packet sau

Redirect không nói rằng packet vừa rồi bị loại bỏ. Router vẫn chuyển tiếp packet đó, đồng thời báo cho host rằng những packet sau tới cùng đích nên đi qua next hop phù hợp hơn. Đây là cơ chế router báo next hop cho host, không phải giao thức định tuyến tổng quát giữa các router.

Giả sử host `H` đang gửi packet tới đích `D` qua router `R2`, nhưng `R1` là next hop tốt hơn và cùng nằm trên link với `H`. `R2` nhận packet, chuyển tiếp nó tới `R1`, rồi gửi Redirect về `H`. Vì packet hiện tại đã được chuyển tiếp, ứng dụng có thể nhận phản hồi bình thường; Redirect tác động đến lựa chọn next hop của traffic tiếp theo tới `D`.

| | ICMPv4 | ICMPv6 |
| --- | --- | --- |
| Type/Code | Type `5`; Code `1` là Redirect cho một host, Code `3` là Redirect cho host kèm Type of Service. Router phải hỗ trợ Code `1`, nên hỗ trợ Code `3`, và không được tạo Code `0` hoặc `2` dành cho network vì phạm vi network mơ hồ trong CIDR. | Type `137`, Code `0`; đây là informational message trong ICMPv6 và thuộc Neighbor Discovery. |
| Nơi chỉ next hop | Field Gateway chứa địa chỉ IPv4 của router hoặc host mà `H` nên dùng; phần quote giúp nhận ra packet gốc và `D`. | Field Destination giữ `D`. Field Target là địa chỉ link-local của router `R1`; nếu `D` chính là neighbor on-link, Target phải bằng Destination. |
| Host chấp nhận thế nào? | Theo RFC 1122, host nên bỏ qua message nếu nó không đến từ first-hop gateway hiện dùng cho `D` hoặc gateway mới không cùng connected subnet. | Host kiểm tra source link-local, Hop Limit `255`, checksum, Code `0`, độ dài tối thiểu 40 byte, đúng first-hop hiện dùng cho `D`, Destination không multicast, Target đúng dạng và options hợp lệ. |

Với ICMPv4, router chỉ được phát Redirect khi packet đi ra cùng physical interface mà nó đi vào, địa chỉ nguồn của packet gốc nằm cùng logical subnet với next hop, và packet không dùng source-route option. Địa chỉ nguồn của chính ICMP Redirect cũng phải nằm cùng logical subnet với `D`. Router chạy routing protocol không được dùng Redirect học được để quyết định đường chuyển tiếp; router không chạy routing protocol chỉ có thể dùng chúng nếu được cấu hình cho phép. Trong mạng CIDR, RFC 1812 yêu cầu router dùng host Redirect thay vì network Redirect; vì vậy route được sửa cho `D` cụ thể, không phải toàn bộ prefix theo suy đoán.

Với ICMPv6, router nên gửi Redirect khi nó chuyển tiếp packet không được chỉ rõ gửi tới chính router, nguồn packet là một neighbor, đích là unicast, và router biết có next hop tốt hơn nằm cùng link với nguồn. RFC 4861 yêu cầu router giới hạn tốc độ gửi Redirect. Field Target là địa chỉ cần dùng cho packet sau; nếu đó là router, dùng địa chỉ link-local của router. Nếu Target bằng Destination, đích được báo là on-link. Message có thể kèm **Target Link-Layer Address** để cập nhật Neighbor Cache và **Redirected Header** chứa phần packet gốc vừa đủ theo giới hạn MTU. Theo RFC 4861, host nên cập nhật Destination Cache cho mọi flow tới `D`, không chỉ flow có Flow Label xuất hiện trong phần header được trích dẫn. Nếu Target Link-Layer Address làm Neighbor Cache đổi địa chỉ MAC, entry được đánh dấu `STALE` để kiểm tra reachability lại. Router IPv6 không được cập nhật bảng định tuyến của chính nó khi nhận Redirect.

Trong Redirect IPv6, hai option được định nghĩa để dùng là **Target Link-Layer Address** và **Redirected Header**. Option không nhận diện được phải được bỏ qua; option đã biết nhưng không dành cho Redirect cũng bị bỏ qua. Mọi option xuất hiện phải có độ dài khác `0`. Host không được loại Redirect chỉ vì Target không nằm trong prefix đã cấu hình trên link: ý nghĩa của Redirect chính là cung cấp thông tin rằng Target có thể dùng on-link.

Các kiểm tra IPv6 này không phải xác thực mật mã: Hop Limit `255` ngăn message đi qua router từ link khác, còn source link-local và kiểm tra first-hop gắn nó với router hiện tại; chúng không chứng minh ai trên cùng link được quyền đưa ra gợi ý. IPv4 cũng dựa vào địa chỉ gateway hiện tại và kiểm tra subnet, không phải chữ ký mật mã. Khi điều tra route đổi bất ngờ, hãy kiểm tra interface, gateway hiện tại, packet quote và chính sách Redirect, thay vì xem một message capture được là bằng chứng rằng route mới an toàn.

## Rate limiting làm thay đổi điều gì?

Router hoặc kernel giới hạn số error được tạo để một luồng packet lỗi không chiếm hết băng thông hay tài nguyên control plane. RFC 4443 yêu cầu node giới hạn tốc độ **ICMPv6 error do chính node tạo**; token bucket là phương pháp được khuyến nghị để vẫn cho phép burst ngắn, thay vì làm rơi đều mọi phản hồi dồn gần nhau. Thiết bị có thể dùng giới hạn khác nhau theo message, interface hoặc control plane.

Vì vậy nếu vài probe đầu có phản hồi nhưng các probe sau hiện `*`, có thể control plane đang rate-limit. Điều đó không tự chứng minh data plane đã dừng chuyển tiếp. Cũng không nên xem một con số từ ví dụ trên một máy cụ thể là mặc định cho Linux hay router khác.

## Firewall nên cho qua gì?

Không có một danh sách ICMP phù hợp cho mọi chỗ đặt firewall. Firewall của host, router biên và switch bridge có vai trò khác nhau. Hãy xét IP version, Type/Code, chiều packet, trạng thái flow, interface và message có được mong đợi trong topology đó hay không.

Chặn toàn bộ ICMP thường làm chẩn đoán và Path MTU Discovery kém tin cậy. Chặn PTB hoặc Fragmentation Needed có thể để TCP handshake chạy nhưng làm dữ liệu lớn treo. Với IPv6, ICMPv6 còn mang Neighbor/Router Discovery và MLD; [RFC 4890](https://www.rfc-editor.org/rfc/rfc4890.html) đưa ra khuyến nghị lọc theo vai trò mạng. Hãy dùng nó làm căn cứ xây policy, không sao chép bảng thành ACL cho mọi môi trường.

ICMP error có thể bị giả mạo để làm endpoint tin một lỗi không thuộc flow. Endpoint cần đối chiếu phần packet được trích dẫn với traffic và state mà nó thực sự có; firewall/router cần tránh phát phản hồi tùy tiện. RFC 5927 phân tích riêng cách ICMP giả mạo có thể ảnh hưởng TCP. Với PTB, endpoint cần xác nhận message thuộc packet đã gửi và không hạ PMTU IPv6 xuống thấp hơn mức tối thiểu; xem [RFC 8201](https://www.rfc-editor.org/rfc/rfc8201.html).

## Translator phải đổi cả message và packet được trích dẫn

Khi gateway dịch IPv4 sang IPv6 hoặc ngược lại, nó không thể chỉ thay Type. IP header, ICMP Type/Code/checksum và phần packet gốc được quote đều cần được ánh xạ theo [SIIT, RFC 7915](https://www.rfc-editor.org/rfc/rfc7915.html). Checksum ICMPv6 dùng pseudo-header còn checksum ICMPv4 thì không; header IPv4 và IPv6 cũng dài khác nhau, nên kích thước MTU cần được xử lý.

Không phải mọi ICMP message đều có ánh xạ tương ứng. Message không hỗ trợ có thể bị loại, và cách báo lỗi có thể khác khi đi qua NAT64/translator so với một đường IPv4 hoặc IPv6 native. Khi chẩn đoán, ghi rõ hai đầu đang dùng phiên bản IP nào và thiết bị chuyển đổi ở đâu.

## Tự kiểm tra

**Packet capture thấy IPv6 type 2 từ router. Máy gửi nên làm gì?** Đây là Packet Too Big. Endpoint cần ghép message với packet đã gửi, giảm kích thước trên path liên quan và thử lại dữ liệu; router không fragment packet thay sender.

**Traceroute hiển thị `*` sau vài hop trả lời. Có thể nói tuyến dữ liệu bị ngắt tại hop đó không?** Chưa. Probe hoặc ICMP reply có thể bị lọc/rate-limit dù router vẫn chuyển tiếp traffic ứng dụng. So sánh các probe khác và kiểm tra flow ứng dụng.

**Đích nhận fragment số `0` và `2` của một datagram ba mảnh, nhưng không nhận fragment số `1`. Khi thời hạn ráp hết, nên phân biệt hai mã Time Exceeded thế nào?** Nếu đích gửi báo lỗi, IPv4 dùng Type `11` Code `1`, IPv6 dùng Type `3` Code `1`: datagram chưa ráp xong. Đây không phải Code `0` do TTL/Hop Limit hết ở router. Đích cũng có thể không phát được hoặc không phát ICMP vì policy, rate limit hay mất gói.

**Tại sao không trả ICMP error cho mọi packet có vấn đề?** Một error có thể kích hoạt error khác, tạo vòng lặp hoặc bão phản hồi. Quy tắc lọc nguồn và giới hạn tốc độ giúp giảm hệ quả đó.

**IPv4 Type `12` Code `2` báo gì, và Code `1` có cùng nghĩa không?** Code `2` báo độ dài sai; Code `1` chỉ trường hợp thiếu một option bắt buộc. Nếu translator chuyển Code `2` sang IPv6, kết quả có thể là Type `4` Code `0` khi Pointer được ánh xạ; đừng suy ra điều đó chỉ từ tên Type.

**Host gửi một packet tới `D` qua `R2`, nhận Redirect hợp lệ chỉ `R1`, rồi ứng dụng vẫn nhận được phản hồi. Có mâu thuẫn không?** Không. Router `R2` đã chuyển tiếp packet hiện tại tới `R1`; Redirect chỉ đổi next hop cho những packet sau. Host vẫn cần kiểm tra Redirect theo quy tắc của đúng phiên bản IP trước khi cập nhật route hoặc destination cache.

Đọc ICMP đúng nghĩa là ghép **message với packet gốc**, rồi mới suy luận về đường đi. Type/Code cho biết loại sự kiện; quoted packet, route, state và policy mới giúp ta xác định sự kiện đó có liên quan tới flow đang điều tra hay không.

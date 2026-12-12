---
title: "BGP path selection, policy và route filtering"
category: "Network"
tags: ["network", "routing", "bgp"]
description: "Theo dõi một prefix qua các bước nhận, lọc, chọn và quảng bá; hiểu các thuộc tính BGP, RPKI origin validation và giới hạn của từng bảo đảm."
sources:
  - title: "A Border Gateway Protocol 4 (BGP-4)"
    url: "https://www.rfc-editor.org/rfc/rfc4271.html"
  - title: "Default External BGP Route Propagation Behavior without Policies"
    url: "https://www.rfc-editor.org/rfc/rfc8212.html"
  - title: "BGP Operations and Security"
    url: "https://www.rfc-editor.org/rfc/rfc7454.html"
  - title: "BGP Prefix Origin Validation"
    url: "https://www.rfc-editor.org/rfc/rfc6811.html"
  - title: "Clarifications to BGP Origin Validation Based on RPKI"
    url: "https://www.rfc-editor.org/rfc/rfc8481.html"
  - title: "RPKI Origin Validation for BGP Export"
    url: "https://www.rfc-editor.org/rfc/rfc8893.html"
  - title: "Problem Definition and Classification of BGP Route Leaks"
    url: "https://www.rfc-editor.org/rfc/rfc7908.html"
  - title: "Route Leak Prevention and Detection Using Roles in UPDATE and OPEN Messages"
    url: "https://www.rfc-editor.org/rfc/rfc9234.html"
  - title: "Advertisement of Multiple Paths in BGP"
    url: "https://www.rfc-editor.org/rfc/rfc7911.html"
  - title: "A Profile for Route Origin Authorizations (ROAs)"
    url: "https://www.rfc-editor.org/rfc/rfc9582.html"
updated: 2026-10-29
translationKey: "network/bgp-path-selection-filtering"
---

Một router có thể nhận cùng một prefix từ nhiều mạng khác nhau. Nó phải quyết định đường nào được dùng, rồi quyết định route nào được gửi tiếp cho từng hàng xóm. Hai quyết định này dựa trên chính sách của mạng quản lý router; số AS trong đường đi chỉ là một phần thông tin.

Ta sẽ theo dõi prefix minh họa `203.0.113.0/24` từ lúc một BGP UPDATE đến router cho tới lúc route được quảng bá hoặc cài để chuyển tiếp packet. Đây là prefix dành cho tài liệu, không phải địa chỉ dịch vụ thật.

## Một route đi qua những bước nào?

BGP là giao thức control plane: nó trao đổi route và thuộc tính. Khi chuyển một packet, router tra bảng forwarding theo địa chỉ đích; trong số các prefix khớp, quy tắc longest-prefix match chọn prefix cụ thể nhất. Vì vậy cần tách hai câu hỏi:

- **Với cùng một prefix**, BGP chọn đường đi nào trong các đường đã nhận?
- **Với một địa chỉ đích**, forwarding chọn prefix nào trong số các prefix đã cài?

Một router có thể giữ route nhận từ peer, route được chọn, route gửi cho từng peer và route đã nạp vào forwarding plane ở các bảng logic riêng. RFC gọi chúng là Adj-RIB-In, Loc-RIB và Adj-RIB-Out. Đây là mô hình để hiểu luồng thông tin; cách một sản phẩm lưu các bảng thật có thể khác.

| Bước | Router đang quyết định gì? | Điều gì có thể khiến route dừng ở đây? |
| --- | --- | --- |
| 1. Nhận UPDATE | Peer gửi NLRI/prefix cùng các path attribute như AS_PATH, NEXT_HOP và MED. | Session có thể Established nhưng peer chưa gửi prefix này. |
| 2. Import policy | Có nhận route từ hàng xóm này không; có lọc, sửa hoặc gắn thông tin policy không? | Prefix không nằm trong danh sách được phép, AS_PATH không phù hợp hoặc policy từ chối. |
| 3. Kiểm tra khả năng dùng | NEXT_HOP có thể được phân giải tới một đường đi không; route có đủ điều kiện đưa vào lựa chọn không? | NEXT_HOP không reachable hoặc route bị loại bởi policy. |
| 4. Chọn route | So các route còn hợp lệ cho cùng prefix rồi đưa route được chọn vào Loc-RIB. | Route khác có độ ưu tiên policy cao hơn hoặc thắng theo các tiêu chí tiếp theo. |
| 5. Export policy | Có được quảng bá route này cho peer cụ thể không; khi gửi cần biến đổi attribute nào? | Peer không được phép nhận route đó hoặc export policy không cho gửi. |
| 6. Cài forwarding | Routing manager có đưa route đã chọn vào bảng mà data plane sử dụng không? | Có route cạnh tranh từ giao thức khác, NEXT_HOP chưa dùng được hoặc lỗi cài đặt của nền tảng. |

Trong ví dụ cơ bản, ta theo một best path cho mỗi prefix. RFC 7911 định nghĩa Add-Path để hai peer có thể trao đổi nhiều path cho cùng một NLRI; đây là khả năng bổ sung, không làm thay đổi câu hỏi route nào được chọn hoặc policy nào cho phép quảng bá.

Một session ở trạng thái **Established** chỉ nói hai BGP speaker đã thiết lập phiên. Nó không chứng minh prefix đã được gửi, được chấp nhận, thắng chọn đường, quảng bá ra ngoài hay cài vào forwarding table.

### Import và export phải được cấu hình rõ

RFC 8212 quy định hành vi mặc định từ chối đối với phiên eBGP nếu thiếu policy: route trong Adj-RIB-In không đủ điều kiện tham gia quyết định khi chưa áp dụng import policy rõ ràng; route cũng không được thêm vào Adj-RIB-Out để gửi cho eBGP peer nếu chưa có export policy. RFC cho phép implementation có tùy chọn cấu hình khác, nên khi vận hành phải kiểm tra chính sách thực tế của thiết bị.

Điều này biến cấu hình thành một hàng rào: router không vô tình nhận mọi route từ một hàng xóm, cũng không vô tình phát mọi route đang có cho hàng xóm khác. Policy rõ ràng vẫn có thể viết sai; mặc định từ chối không thay thế việc kiểm tra prefix và quan hệ với từng peer. Giới hạn số prefix nhận từ một peer có thể làm cầu chì khi số route tăng bất thường, nhưng không cho biết từng prefix có được phép hay có nguồn gốc đúng hay không.

## Thuộc tính nào ảnh hưởng đến lựa chọn?

Router so route theo các bước, không cộng mọi thuộc tính thành một “điểm đường đi” duy nhất. Trình tự cụ thể có thể có khác biệt do implementation và cấu hình; RFC 4271 định nghĩa các tiêu chí chính sau khi route đã đủ điều kiện.

| Thuộc tính hoặc điều kiện | Cách nó giúp router quyết định | Giới hạn cần nhớ |
| --- | --- | --- |
| NEXT_HOP reachable | Route chỉ có thể được dùng nếu router tìm được đường tới địa chỉ next hop. | NEXT_HOP gần hơn không đồng nghĩa toàn bộ đường tới đích nhanh hơn. |
| LOCAL_PREF | Cho các router trong cùng AS biết mạng này muốn ưu tiên route nào; giá trị cao hơn thường thắng. | Đây là policy nội bộ, không phải phép đo chất lượng đường truyền; không gửi cho eBGP peer trừ trường hợp confederation theo RFC. |
| Route được khởi tạo tại router | Khi các route còn hòa theo những tiêu chí trước, route do chính speaker khởi tạo có thể được ưu tiên theo quyết định trong RFC. | Quy tắc không biến route thành đúng hoặc được phép quảng bá ra mọi peer. |
| AS_PATH | Khi các tiêu chí ưu tiên trước hòa, đường có ít AS hơn thường được ưu tiên. AS_PATH cũng giúp phát hiện route quay lại AS đã đi qua. | Số AS không đo khoảng cách, latency, băng thông hay mức tắc nghẽn; AS_PATH không phải bằng chứng mật mã về toàn bộ hành trình. |
| ORIGIN | Nếu vẫn hòa, RFC 4271 xếp `IGP` trước `EGP`, rồi `INCOMPLETE`. | `IGP` là giá trị của thuộc tính BGP, không có nghĩa route này vừa được học từ OSPF hay một IGP khác; ORIGIN cũng không phải trạng thái RPKI. |
| MED | Gợi ý cho AS láng giềng nên đi vào AS này qua lối nào; giá trị thấp hơn được ưu tiên khi so sánh áp dụng. | Theo RFC 4271, chỉ so MED giữa route học từ cùng neighboring AS; MED bị thiếu được xem là giá trị thấp nhất. Thiết bị có thể cho phép so MED giữa các AS khác nhau. |
| eBGP hay iBGP, rồi chi phí tới NEXT_HOP | Khi các tiêu chí trên còn hòa, RFC ưu tiên route học qua eBGP hơn iBGP, rồi dùng chi phí IGP tới NEXT_HOP. | Các tie-break cuối và tùy chọn như so MED rộng hơn có thể khác giữa sản phẩm. |

Community là nhãn để policy nhận diện hoặc phân loại route. Bản thân một giá trị community không tự có ý nghĩa giống nhau ở mọi nhà mạng; hai bên phải thống nhất cách hiểu và hành động tương ứng.

## Theo một lần chọn đường

Giả sử router trong AS nội bộ nhận hai route cho cùng prefix `203.0.113.0/24`. Cả hai đã qua import policy, NEXT_HOP đều reachable, và các bước kiểm tra khác không loại route nào.

| Ứng viên | Peer kế bên | AS_PATH | Số AS trong đường | LOCAL_PREF |
| --- | --- | --- | ---: | ---: |
| A | AS64501 | `64501 64497` | 2 | 100 |
| B | AS64502 | `64502 64496 64497` | 3 | 200 |

AS_PATH của A ngắn hơn. Tuy vậy, trong quy trình chọn đường phổ biến, router xét LOCAL_PREF trước AS_PATH nên chọn B vì policy đã đặt giá trị cao hơn. RFC 4271 mô tả độ ưu tiên đầu tiên là kết quả policy nội bộ; cách thiết bị ánh xạ policy và các tie-break tiếp theo cần được kiểm tra theo implementation. Đây là chủ ý của quản trị mạng: họ có thể muốn ưu tiên hợp đồng, chi phí, năng lực hoặc một chính sách nội bộ khác.

MED của A và B không nên đem so trực tiếp trong ví dụ này: chúng đến từ hai neighboring AS khác nhau. Nếu router nhận hai route từ cùng AS64501, các tiêu chí trước hòa, MED của route A là 20 còn route B là 50, thì MED thấp hơn có thể khiến router chọn A. MED gợi ý điểm vào cho AS nhận route; nó không phải phép đo latency end-to-end.

Nếu chỉ đổi LOCAL_PREF của A từ 100 thành 250, còn điều kiện khác giữ nguyên, A sẽ thắng trước cả khi router cần so độ dài AS_PATH. Thay đổi đó không nói đường A bỗng ngắn hơn; policy đã đổi ưu tiên.

## Quảng bá route cũng là một quyết định riêng

Việc chọn B làm route tốt nhất cho chính router **không** có nghĩa router sẽ gửi B cho mọi hàng xóm. Export policy được áp dụng riêng theo peer. Một route leak là việc route được lan truyền ra ngoài phạm vi policy hoặc thỏa thuận dự kiến; ví dụ, một AS chuyển tiếp route nhận từ upstream này sang upstream khác dù không đóng vai trò transit cho tuyến đó. RFC 7908 phân loại các kiểu rò rỉ route; quy tắc xuất cụ thể còn phụ thuộc quan hệ và hợp đồng, nên cần allowlist cho từng peer thay vì suy ra từ việc route đã tồn tại trong Loc-RIB.

Trong iBGP, route học từ một iBGP peer thường không được quảng bá lại sang một iBGP peer khác. Quy tắc này tránh vòng lặp nhưng làm full mesh khó mở rộng; route reflector hoặc confederation cung cấp cách tổ chức khác với quy tắc riêng. LOCAL_PREF được lan truyền trong AS qua iBGP để các router cùng áp dụng policy nội bộ, không gửi ra eBGP.

Khi gửi route ra eBGP, router thêm AS của mình vào AS_PATH. Nếu một router thấy AS của mình đã có trong AS_PATH, nó thường loại route để tránh dùng một đường quay vòng qua chính AS đó. Cơ chế này giúp phát hiện một số vòng lặp theo AS, nhưng không xác thực bằng mật mã từng AS trong đường đi.

## RPKI kiểm tra nguồn gốc prefix đến đâu?

Route Origin Validation (ROV) so prefix được quảng bá và AS được xem là origin với dữ liệu đã xác thực từ ROA. Ví dụ ROA cho phép AS64497 khởi tạo `203.0.113.0/24`, với `maxLength=24`:

| Route nhận được | Trạng thái | Vì sao? |
| --- | --- | --- |
| `203.0.113.0/24`, origin AS64497 | Valid | Prefix và origin khớp quyền được cấp. |
| `203.0.113.0/24`, origin AS64501 | Invalid | Có ROA bao phủ prefix nhưng không cấp quyền cho origin này. |
| `203.0.113.0/25`, origin AS64497 | Invalid | ROA không cho phép độ dài cụ thể hơn /24 vì `maxLength=24`. |
| Prefix không được ROA hợp lệ nào bao phủ | NotFound | Chưa có thông tin ROA để kết luận route đúng hay sai. |

ROV kiểm tra quyền **khởi tạo prefix**, không xác thực toàn bộ AS_PATH, peer truyền route, chất lượng đường đi hay quyền sử dụng dịch vụ ở đích. Một route Valid vẫn có thể được quảng bá sai cho một peer và tạo route leak. NotFound có nghĩa là chưa có dữ liệu phủ để kiểm tra; nó không đồng nghĩa với Invalid.

Bộ kiểm tra gắn trạng thái Valid, Invalid hoặc NotFound. Quản trị viên quyết định policy sẽ làm gì với từng trạng thái, chẳng hạn từ chối Invalid hoặc chỉ ghi log. RFC yêu cầu implementation hỗ trợ policy dựa trên trạng thái, nhưng không cho phép tự ý loại route chỉ vì đã tính được trạng thái nếu operator chưa cấu hình hành động đó. ROA mô tả quyền khởi tạo prefix; nó không phải danh sách hoàn chỉnh mọi đường hợp lệ để tới prefix.

## Điều tra khi route mong đợi không hoạt động

Kiểm tra theo cùng thứ tự route đi qua router:

1. Session với đúng peer đã Established chưa?
2. Peer có gửi đúng prefix và path attribute không?
3. Import policy, prefix filter và ROV gắn trạng thái gì?
4. NEXT_HOP có phân giải được không?
5. Route có đủ điều kiện không; route nào thắng cho chính prefix đó?
6. Export policy có cho gửi route sang peer đích không; Adj-RIB-Out thực tế chứa gì?
7. Routing manager có chọn route BGP để cài vào FIB không?
8. Nếu route đã cài, packet có khớp prefix đó theo longest-prefix match không?

Câu hỏi “BGP đã nhận route chưa?” khác với “router có đang chuyển packet theo route đó không?”. Mỗi câu thuộc một giai đoạn khác và cần bằng chứng khác.

## Tự kiểm tra

**Hai route cùng prefix có AS_PATH dài lần lượt 2 và 3 AS. Route dài hơn có LOCAL_PREF 200, route ngắn hơn có LOCAL_PREF 100. Cả hai đều qua filter và có NEXT_HOP dùng được. Route nào được chọn?** Route dài hơn: LOCAL_PREF 200 thắng trước khi độ dài AS_PATH được dùng để phân biệt. Nếu đổi LOCAL_PREF của route ngắn thành 250, route ngắn sẽ thắng; điều đó phản ánh policy đổi chứ không phải phép đo vật lý.

**Một prefix nhận trạng thái RPKI NotFound. Có thể kết luận nó sai nguồn gốc rồi loại bỏ không?** Không. NotFound nói rằng chưa có ROA hợp lệ bao phủ để đánh giá. Operator phải đặt policy phù hợp; trạng thái này tự nó không chứng minh route hợp lệ hay bất hợp lệ.

**Peer đang Established nhưng prefix không có trong bảng forwarding. Hãy nêu hai chỗ cần kiểm tra trước.** Kiểm tra peer có gửi prefix và import policy có chấp nhận không; sau đó xem NEXT_HOP có reachable và route có thắng lựa chọn cho prefix đó không. Nếu route đã được chọn, tiếp tục kiểm tra export/FIB thay vì quy mọi lỗi cho session.

## Đọc tiếp

- [Internet routing và vai trò của BGP](/vi/notes/network/internet-routing-as-bgp/): các AS trao đổi reachability như thế nào.
- [Chẩn đoán interface, route và neighbor trên Linux](/vi/notes/network/network-diagnostics-interfaces-routes/): xem route và trạng thái forwarding ở host.
- [Định tuyến, next hop và gateway](/vi/notes/network/routing-next-hop-and-gateway/): nối quyết định định tuyến với đường đi của packet.

### Tài liệu đối chiếu

- [RFC 4271 §§3.2, 5.1 và 9.1–9.2](https://www.rfc-editor.org/rfc/rfc4271.html): RIB logic, path attributes, route selection và quảng bá.
- [RFC 8212](https://www.rfc-editor.org/rfc/rfc8212.html): mặc định import/export deny cho eBGP nếu thiếu policy rõ.
- [RFC 7454](https://www.rfc-editor.org/rfc/rfc7454.html): thực hành lọc prefix, giới hạn số route và bảo vệ vận hành BGP.
- [RFC 7908](https://www.rfc-editor.org/rfc/rfc7908.html) và [RFC 9234](https://www.rfc-editor.org/rfc/rfc9234.html): phân loại route leak và cơ chế roles/OTC giúp phát hiện hoặc ngăn một số kiểu lan truyền sai quan hệ.
- [RFC 7911](https://www.rfc-editor.org/rfc/rfc7911.html): Add-Path cho phép quảng bá nhiều path cho cùng một NLRI.
- [RFC 6811](https://www.rfc-editor.org/rfc/rfc6811.html), [RFC 8481](https://www.rfc-editor.org/rfc/rfc8481.html), [RFC 8893](https://www.rfc-editor.org/rfc/rfc8893.html): trạng thái ROV, điều khiển policy và kiểm tra origin khi export.
- [RFC 9582](https://www.rfc-editor.org/rfc/rfc9582.html): định dạng ROA hiện hành.

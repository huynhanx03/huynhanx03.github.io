---
title: "Internet routing: ISP, AS và BGP"
category: "Network"
tags: ["network", "routing", "bgp", "internet"]
description: "Theo dấu một packet qua các Autonomous System, phân biệt peering với transit, hiểu vai trò của IXP và giới hạn của route announcement."
sources:
  - title: "Guidelines for creation, selection, and registration of an Autonomous System"
    url: "https://www.rfc-editor.org/rfc/rfc1930.html"
  - title: "A Border Gateway Protocol 4 (BGP-4)"
    url: "https://www.rfc-editor.org/rfc/rfc4271.html"
  - title: "Internet Exchange BGP Route Server"
    url: "https://www.rfc-editor.org/rfc/rfc7947.html"
  - title: "Default External BGP Route Propagation Behavior without Policies"
    url: "https://www.rfc-editor.org/rfc/rfc8212.html"
  - title: "Problem Definition and Classification of BGP Route Leaks"
    url: "https://www.rfc-editor.org/rfc/rfc7908.html"
  - title: "Route Leak Prevention and Detection Using Roles in UPDATE and OPEN Messages"
    url: "https://www.rfc-editor.org/rfc/rfc9234.html"
  - title: "BGP Prefix Origin Validation"
    url: "https://www.rfc-editor.org/rfc/rfc6811.html"
  - title: "Clarifications to BGP Origin Validation Based on RPKI"
    url: "https://www.rfc-editor.org/rfc/rfc8481.html"
  - title: "A Profile for Route Origin Authorizations (ROAs)"
    url: "https://www.rfc-editor.org/rfc/rfc9582.html"
  - title: "Requirements for IP Version 4 Routers"
    url: "https://www.rfc-editor.org/rfc/rfc1812.html"
  - title: "IPv6 Prefix Length Recommendation for Forwarding"
    url: "https://www.rfc-editor.org/rfc/rfc7608.html"
updated: 2026-10-29
translationKey: "network/internet-routing-as-bgp"
---

Một công ty có máy chủ cần được truy cập từ nhiều mạng trên Internet. Công ty có thể nối mạng của mình với hai ISP để chọn đường ra và giữ kết nối khi một uplink gặp sự cố. Nhưng một ISP không thể tự biết toàn bộ mạng nào đang hoạt động nếu các mạng không thông báo reachability cho nhau.

BGP giải quyết việc trao đổi reachability giữa các mạng. Để hiểu Internet routing, ta cần theo cả ba thứ: ai quản lý một mạng, route được trao đổi theo chính sách nào, và router thực sự chuyển packet qua các next hop ra sao.

## Autonomous System là ranh giới của một chính sách routing

**Autonomous System (AS)** là nhóm prefix do một hay nhiều đơn vị vận hành, nhưng trình bày với các AS khác như một miền có chính sách routing thống nhất. AS được nhận dạng bằng ASN. Một AS không đồng nghĩa với một router, một tòa nhà, một ISP hay một giao thức IGP duy nhất. Tổ chức bên trong có thể dùng nhiều IGP và metric; điều quan trọng ở ranh giới liên mạng là chính sách mà AS đó trình bày ra ngoài.

| Phạm vi | Câu hỏi chính | Giao thức thường gặp |
| --- | --- | --- |
| Bên trong một AS | Router nào có đường tới mạng nội bộ và chi phí tới next hop là bao nhiêu? | IGP như OSPF hoặc IS-IS; cấu hình static cũng có thể tham gia. |
| Giữa các AS | Prefix nào được công bố, nhận hoặc chuyển tiếp cho từng mạng khác? | BGP, thường là eBGP giữa AS và iBGP để phân phối route trong cùng AS. |

IGP và BGP không thay nhau làm cùng một việc. BGP có thể cho biết route tới một prefix bên ngoài và một địa chỉ NEXT_HOP. Router vẫn cần bảng định tuyến nội bộ để phân giải NEXT_HOP đó thành interface và next hop ở liên kết kế tiếp. Nếu BGP học được prefix nhưng NEXT_HOP không reachable, route có thể không dùng được.

## Bản đồ các mạng trong ví dụ

Giả sử khách hàng AS64510 có hai kết nối tới hai nhà cung cấp. AS64497 công bố prefix chứa máy chủ đích:

```text
                    Provider AS64500
                   /                 \
Client -- AS64510                       ... -- AS64497 -- Server prefix
                   \                 /
                    Provider AS64501
```

Các đường nối là quan hệ liên kết mạng, không phải cam kết packet sẽ luôn đi theo nhánh vẽ. AS64510 và từng provider trao đổi route bằng eBGP. Bên trong mỗi AS, IGP và cấu hình routing đưa packet tới router biên phù hợp. Router biên lại chọn route theo chính sách của AS mình.

BGP chạy ở **control plane**: các router gửi UPDATE để thông báo prefix và thuộc tính. Packet của người dùng chạy ở **data plane** qua các router và interface mà forwarding table đã chọn. Vì vậy AS_PATH trong một route là thông tin về đường quảng bá trong control plane; nó không phải bản packet capture ghi chính xác từng router mà packet đã đi qua.

## Transit, peering và Internet Exchange Point

**Transit** là dịch vụ mà một provider cung cấp reachability tới nhiều mạng khác, thường là phần còn lại của Internet theo hợp đồng. **Peering** là hai mạng trao đổi traffic theo thỏa thuận giữa họ; một peering thông thường không tự cấp quyền đi qua mạng kia tới mọi đích Internet.

Các quan hệ này ảnh hưởng route nào mỗi bên cho phép lan truyền. Mô hình đơn giản trong RFC 9234 minh họa các quy tắc phổ biến:

| Quan hệ BGP | Mạng này thường quảng bá cho phía bên kia | Cần nhớ |
| --- | --- | --- |
| Customer → Provider | Prefix do mình khởi tạo và route nhận từ khách hàng của mình. | Customer thường không gửi route học từ một provider khác sang provider này nếu không cung cấp transit theo thỏa thuận. |
| Provider → Customer | Có thể cung cấp nhiều route để khách hàng tới phần còn lại của Internet. | Provider cũng có thể cung cấp default route hoặc một tập route giới hạn theo hợp đồng. |
| Peer ↔ Peer | Thường là prefix của chính mạng và các khách hàng của mạng đó. | Peering không mặc nhiên cho phép hai bên làm transit cho mọi mạng thứ ba. |

Đây là mô hình routing phổ biến, không phải mô tả mọi hợp đồng. Hai bên có thể có thỏa thuận phức tạp hơn; policy thực tế phải phản ánh thỏa thuận đó. RFC 8212 còn đặt mặc định từ chối route eBGP nếu thiếu import hoặc export policy tường minh, trừ khi implementation được cấu hình hành vi khác.

Internet Exchange Point (IXP) cung cấp hạ tầng để các mạng kết nối, thường qua Ethernet dùng chung. Có thể lập các phiên BGP song phương trực tiếp. Một số IXP còn vận hành **route server** để làm trung gian trao đổi route cho nhiều thành viên qua một phiên eBGP tới server đó.

Route server chuyển thông tin route theo policy; nó không chuyển tiếp packet của người dùng và không phải router nằm giữa hai thành viên. Packet giữa hai mạng vẫn đi trên fabric của IXP giữa router biên của chúng. Việc có mặt tại cùng IXP cũng không tự tạo quan hệ peering: các bên vẫn cần chọn và cấu hình cách trao đổi route.

## Theo một packet đi và một packet về

Một client trong AS64510 gửi packet tới máy chủ thuộc prefix của AS64497. Một lượt xử lý đơn giản diễn ra như sau:

1. Host so địa chỉ đích với subnet của mình. Vì đích ở mạng khác, host gửi packet tới default gateway.
2. Gateway hoặc router nội bộ dùng route trong IGP/static table để đưa packet tới router biên.
3. Router biên tra route tới prefix máy chủ. Nếu cả hai provider đều quảng bá route và policy chọn AS64500, packet đi qua uplink tới provider đó.
4. Mỗi AS tiếp theo tự tra forwarding table và chuyển packet tới next hop. BGP không điều khiển từng bước chuyển tiếp bên trong mọi router trên đường.
5. Khi server trả lời, AS64497 lại chọn cách tới prefix của client theo route và policy mà nó đã nhận. Nó có thể gửi về qua AS64501 thay vì AS64500.

Vì mỗi AS tự chọn route và export policy, chiều đi và chiều về có thể khác nhau. Đó là **asymmetric routing**. Nó không mặc nhiên là lỗi, nhưng có thể làm chẩn đoán khó hơn; một firewall lưu trạng thái hoặc cơ chế chống giả mạo đặt ở một đường cụ thể cũng cần được xét nếu chỉ một chiều bị chặn. Traceroute cho thấy phản hồi từ một lượt dò tại một thời điểm, không phải lời hứa rằng mọi packet hay chiều ngược lại dùng cùng đường.

## Prefix nào được chọn cho một địa chỉ đích?

Forwarding table có thể chứa nhiều prefix khớp địa chỉ đích. Router dùng **longest-prefix match**: trong số các prefix khớp, prefix có nhiều bit mạng nhất sẽ được chọn.

| Route trong forwarding table | Địa chỉ đích ví dụ | Kết quả |
| --- | --- | --- |
| `198.51.100.0/23` qua Provider A | `198.51.100.42` | Khớp, nhưng ít cụ thể hơn. |
| `198.51.100.0/24` qua Provider B | `198.51.100.42` | Cũng khớp; /24 cụ thể hơn nên packet đi theo route này. |

Quy tắc này hoạt động sau khi route đã được xử lý và cài vào forwarding table. BGP so các route quảng bá cho cùng NLRI/prefix; forwarding chọn giữa các prefix khác độ dài cho địa chỉ đích cụ thể. Vì thế một route /24 có thể được dùng dù một route /23 có thuộc tính BGP khác hoặc đi qua provider khác. Xem [CIDR và cách chia subnet](/vi/notes/network/cidr-subnetting-worked-examples/) để đọc biên prefix.

## Route leak, hijack và giới hạn của RPKI

Một route announcement không tự chứng minh rằng mọi host trong prefix đang hoạt động hay traffic có thể tới được. Route leak xảy ra khi một AS lan truyền route vượt ra ngoài phạm vi policy dự kiến; ví dụ, một khách hàng chuyển route nhận từ Provider A sang Provider B dù không có thỏa thuận làm transit cho route ấy. Route leak có thể làm traffic bị chuyển qua đường ngoài dự kiến hoặc bị black-hole.

Route hijack là tình huống một AS quảng bá prefix như thể mình là origin dù chủ prefix không cấp quyền đó. RPKI Route Origin Validation (ROV) dùng các bản ghi VRP được tạo từ ROA đã xác thực để phân loại prefix/origin:

- **Valid:** có ít nhất một VRP bao phủ prefix; origin ASN được cho phép và độ dài prefix không vượt `maxLength`.
- **Invalid:** có ít nhất một VRP bao phủ prefix nhưng không VRP nào cho phép đúng cặp origin ASN và độ dài prefix này.
- **NotFound:** không có VRP nào bao phủ prefix.

ROV chỉ gán trạng thái; nó không tự động loại route. Người vận hành phải cấu hình policy để quyết định giữ, giảm ưu tiên hay từ chối route theo trạng thái đó. `Invalid` là dấu hiệu thông tin cấp quyền không khớp, chưa tự chứng minh có hành vi chiếm prefix; ROA sai hoặc cũ cũng có thể làm một route hợp lệ bị đánh dấu sai.

ROV xác minh **quyền origin của prefix**, không xác minh toàn bộ AS_PATH, quan hệ peering, hay việc route được quảng bá đúng phạm vi. Route leak vẫn có thể mang origin hợp lệ; NotFound cũng không đồng nghĩa prefix bị chiếm. Người vận hành cần kết hợp origin validation với import/export policy, lọc prefix và quy tắc quan hệ BGP. RFC 9234 bổ sung BGP Role và thuộc tính OTC để giúp phát hiện hoặc ngăn một số kiểu route leak khi hai peer cùng hỗ trợ và cấu hình đúng.

## Tự kiểm tra

**Bảng forwarding có `198.51.100.0/23` qua Provider A và `198.51.100.0/24` qua Provider B. Packet tới `198.51.100.42` đi đường nào?** Qua Provider B, vì địa chỉ đích nằm trong cả hai prefix nhưng /24 cụ thể hơn. Đây là quyết định longest-prefix match; BGP path selection so sánh các route cho cùng prefix chứ không dùng AS_PATH để chọn giữa /23 và /24.

**Một thành viên IXP dùng route server. Packet của họ có đi xuyên qua máy route server không?** Không. Route server phân phối thông tin route; router của hai thành viên gửi packet trực tiếp qua fabric IXP theo forwarding state của chúng.

**Prefix có trạng thái RPKI Valid thì đã chứng minh route không thể bị leak chưa?** Chưa. Valid chỉ xác nhận ROA cho phép origin công bố prefix với độ dài đó; export policy và quan hệ với peer vẫn có thể sai.

## Đọc tiếp

- [BGP path selection, policy và lọc route](/vi/notes/network/bgp-path-selection-filtering/): theo dõi một prefix qua import, chọn đường và export policy.
- [Định tuyến, next hop và gateway](/vi/notes/network/routing-next-hop-and-gateway/): xem router biến route thành quyết định chuyển packet như thế nào.
- [CIDR và cách chia subnet qua ví dụ](/vi/notes/network/cidr-subnetting-worked-examples/): luyện đọc prefix và địa chỉ mạng.

### Tài liệu đối chiếu

- [RFC 1930](https://www.rfc-editor.org/rfc/rfc1930.html): AS là miền có một chính sách routing thống nhất khi trình bày với bên ngoài.
- [RFC 4271](https://www.rfc-editor.org/rfc/rfc4271.html): BGP, route attributes, AS_PATH, UPDATE và các bảng RIB logic.
- [RFC 7947](https://www.rfc-editor.org/rfc/rfc7947.html): IXP route server trao đổi reachability nhưng không chuyển tiếp traffic.
- [RFC 8212](https://www.rfc-editor.org/rfc/rfc8212.html): mặc định eBGP từ chối import/export khi thiếu policy tường minh.
- [RFC 7908](https://www.rfc-editor.org/rfc/rfc7908.html) và [RFC 9234](https://www.rfc-editor.org/rfc/rfc9234.html): phạm vi route leak, BGP roles và OTC.
- [RFC 6811](https://www.rfc-editor.org/rfc/rfc6811.html), [RFC 8481](https://www.rfc-editor.org/rfc/rfc8481.html), và [RFC 9582](https://www.rfc-editor.org/rfc/rfc9582.html): trạng thái origin validation, giới hạn của nó và định dạng ROA.
- [RFC 1812 §5.2.4.3](https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.3) và [RFC 7608](https://www.rfc-editor.org/rfc/rfc7608.html): longest-prefix match ở bước forwarding.

---
title: "DHCP relay, lease renewal và option"
category: "Network"
tags: ["network", "dhcp", "relay", "configuration"]
description: "Theo dấu DHCP qua subnet, đọc chu kỳ renew/rebind và hiểu metadata relay cùng ranh giới tin cậy."
updated: 2026-10-29
translationKey: "network/dhcp-relay-renewal"
---

DHCPDISCOVER ban đầu là broadcast trên link của client. Router không tự chuyển tiếp broadcast đó sang mọi mạng khác, vì làm vậy sẽ khiến một yêu cầu cấu hình cục bộ lan rộng ngoài ý muốn. **DHCP relay** là thành phần được cấu hình rõ ràng để mang giao dịch ấy tới máy chủ ở subnet khác.

Ta sẽ lần theo một client trong VLAN `10.42.0.0/24` tới server DHCP đặt ở mạng quản trị, rồi quay lại client. Sau đó ta theo dõi một lease tám giờ và xác định chính xác lúc nào client còn được dùng địa chỉ, lúc nào phải hỏi server khác và điều gì xảy ra nếu có NAK.

## Relay chuyển giao dịch DHCPv4 như thế nào?

Giả sử relay có interface `10.42.0.1` trên VLAN client và biết server `10.0.0.10`:

1. Client broadcast DISCOVER trong `10.42.0.0/24`.
2. Relay nhận broadcast và chuyển message tới `10.0.0.10`. Nó điền `giaddr` bằng địa chỉ relay trên link client.
3. Server dùng `giaddr` để nhận ra subnet cần cấp địa chỉ, chọn pool `10.42.0.0/24` và trả lời relay.
4. Relay chuyển OFFER/ACK về đúng link và client.

`giaddr` cho server biết request đến từ link nào; nó không phải địa chỉ client được cấp. DHCP transaction vẫn được ghép bằng `xid` và định danh client. Khi client đã có lease và biết server, quá trình renewal ở T1 thường đi unicast trực tiếp tới server; nếu đến T2 mà chưa gia hạn được, client chuyển sang broadcast rebinding. Vì vậy, relay thường thấy bước khám phá/cấp lease và có thể không thấy mọi lần renewal.

## Option 82 mang ngữ cảnh của access link

DHCPv4 Relay Agent Information option, thường gọi **Option 82**, cho phép relay thêm thông tin chỉ access network mới biết. Hai ví dụ phổ biến là **Circuit ID** (cổng/VLAN/đường vào) và **Remote ID** (định danh thiết bị truy cập hoặc thuê bao theo cấu hình). Server có thể dùng metadata này để chọn pool hoặc policy chi tiết hơn `giaddr`.

Luồng tin cậy quan trọng: relay thêm option trên request; server phản hồi và echo metadata về relay; relay thường gỡ option trước khi gửi message tới client. Vì server có thể dùng giá trị này để ra quyết định cấp quyền/cấu hình, chỉ relay tin cậy mới được phép cung cấp ngữ cảnh ấy. Thiết bị truy cập phải loại hoặc xử lý đúng metadata do client giả mạo gửi lên; server không nên tin một giá trị chỉ vì nó mang tên Circuit ID.

## Xác thực metadata relay riêng với xác thực client

DHCPv4 Authentication option 90 xác thực message giữa client và server, nhưng không bao phủ Option 82 do relay thêm sau khi nhận message. RFC 3118 cố ý loại Option 82 khỏi phép tính MAC vì nội dung này chưa tồn tại ở phía client.

[RFC 4030](https://www.rfc-editor.org/rfc/rfc4030.html) định nghĩa **Authentication suboption** bên trong Option 82 để relay và server kiểm tra riêng metadata relay. Relay và server cấu hình shared secret; thuật toán 1 dùng HMAC-SHA1 với Key ID 32 bit và tag 160 bit, còn RDM 1 dùng counter tăng dần để phát hiện message cũ bị phát lại. Server chỉ nên tin metadata sau khi xác thực suboption; server cũng tạo suboption riêng trong phản hồi để relay kiểm tra trước khi chuyển tiếp.

Đây vẫn là xác thực/toàn vẹn, không mã hóa payload, và nó không chứng minh danh tính của client cuối. Hai bên phải hỗ trợ và cấu hình khóa/counter phù hợp; RFC 4030 xem đây là cơ chế tùy chọn và khuyến nghị mặc định tắt. Có thể dùng IPsec theo RFC 8213 để bảo vệ hop relay–server, nhưng đó là một cơ chế khác với HMAC trong suboption.

## DHCPv6 relay có dạng bọc message riêng

DHCPv6 không dùng `giaddr` như DHCPv4. Client gửi từ UDP port 546 tới multicast link-local `ff02::1:2` ở port 547; relay có thể bọc message trong **RELAY-FORW**. Message này mang `link-address` để server xác định link cần cấp cấu hình, cùng các option như Interface-ID khi cần chỉ rõ interface/đường quay về. Server gửi **RELAY-REPL**; relay gỡ lớp bọc rồi chuyển message xuống link client. Nhiều relay có thể lồng nhau, nên server xử lý response theo đúng chuỗi relay.

DHCPv6 relay metadata cũng là thông tin hạ tầng cần bảo vệ. Không nên gộp Option 82 và relay option của DHCPv6 thành một format: mục tiêu tương tự nhưng message, trường link và cách đóng gói khác nhau.

## Switch Layer 2 có thể gắn ngữ cảnh mà không làm router

Một relay Layer 3 có địa chỉ IP và có thể chuyển gói giữa các subnet. Switch Layer 2 chỉ bridge frame; nó có thể biết client đi vào cổng nào nhưng không có đủ chức năng IP để làm relay thông thường. **Lightweight DHCPv6 Relay Agent (LDRA)** đặt chức năng relay ngay trên access switch: nó chặn DHCPv6 ở cổng hướng client, thêm thông tin cổng, rồi chuyển message lên phía server. LDRA không cấp địa chỉ và cũng không định tuyến traffic IP của client.

Giả sử client vừa kết nối vào cổng 7 và gửi DHCPv6 `SOLICIT`. LDRA tạo `RELAY-FORW`, bọc message gốc trong `Relay Message`, đặt `link-address` thành `::` vì switch không xác định subnet bằng một địa chỉ relay Layer 3, và sao chép địa chỉ IP nguồn của client vào `peer-address`. Nó thêm `Interface-ID` đã cấu hình cho cổng 7. Server giữ nguyên ngữ cảnh đó và phải đưa `Interface-ID` vào `RELAY-REPL`; LDRA dùng nó để kiểm tra cổng hợp lệ, gỡ lớp bọc và chuyển phần DHCPv6 bên trong về đúng cổng 7. `Interface-ID` là giá trị mờ do hai phía cấu hình cùng hiểu; server có thể dùng nó cho policy nhưng không nên tự phân tích cấu trúc nội bộ của giá trị.

Nếu giữa switch và server còn relay Layer 3, relay phía trên bọc thêm một lớp `RELAY-FORW`. Mỗi lớp có `hop-count` riêng và chứa message relay phía dưới; khi trả lời, các lớp được gỡ theo thứ tự ngược lại. Nhờ vậy server vẫn có thể nhận ngữ cảnh của cổng client dù thiết bị Layer 2 không có địa chỉ để làm relay IP.

LDRA phân loại interface thành hướng client và hướng mạng; interface phía client còn được cấu hình là tin cậy hay không tin cậy. Trên phía client, nó loại các message chỉ server/relay được gửi như `ADVERTISE`, `REPLY`, `RECONFIGURE` và `RELAY-REPL`; nếu cổng không tin cậy gửi `RELAY-FORW`, LDRA cũng loại gói đó. Trên phía mạng, nó chỉ xử lý `RELAY-REPL` hợp lệ rồi chuyển đến interface có `Interface-ID` khớp. Những kiểm tra này giới hạn đường đi của message, nhưng không phải xác thực mật mã: kẻ tấn công trên một cổng được cấu hình tin cậy hoặc relay giả ở phía mạng vẫn cần được xử lý bằng trust boundary và bảo vệ hạ tầng phù hợp. RFC 6221 cũng khuyến nghị rate-limit DHCPv6 từ client để tránh một thiết bị làm LDRA tốn quá nhiều tài nguyên.

Với DHCPv4, sách mô tả một đề xuất Layer 2 relay trong Internet-Draft: switch không điền `giaddr`, mà thêm Option 82 rồi broadcast/flood request về phía relay/server; nếu một LDRA đã thấy Option 82 thì không thêm bản thứ hai. Relay có thể bắt phản hồi broadcast, gỡ Option 82 và gửi về client ban đầu. Server khi đó phải hiểu message có Option 82 dù `giaddr` chưa được điền. Tài liệu IPv4 mà sách trích là Internet-Draft đã hết hạn, không phải RFC chuẩn hóa hành vi phổ quát; coi chi tiết này là một thiết kế được đề xuất, và kiểm tra tài liệu của thiết bị cụ thể trước khi áp dụng.

## Lease Query giúp relay dựng lại binding đã mất

Một relay hoặc access concentrator đôi khi cần nhớ máy khách nào đang dùng địa chỉ nào trên cổng hay đường truy cập nào. **Binding** là bản ghi gắn địa chỉ thuê với định danh client và thời hạn lease. Thiết bị có thể *glean* — quan sát các gói DHCP đi qua để học binding — rồi dùng bảng đó cho chống giả mạo địa chỉ hoặc cài route. Nếu relay khởi động lại và mất bảng cục bộ, server DHCP vẫn còn bản ghi lease có thẩm quyền. **Lease Query** cho phép relay hỏi server về bản ghi ấy mà không bắt client xin lease lại qua chuỗi DISCOVER–OFFER–REQUEST–ACK. Đây là truy vấn đọc trạng thái; nó không cấp, gia hạn hay thu hồi lease.

Giả sử bảng relay đang trống sau khi khởi động lại. Client `10.42.0.37` gửi gói dữ liệu từ cổng 7. Relay có thể hỏi theo địa chỉ IP, MAC hoặc Client Identifier; DHCPv4 có thêm query theo Remote ID để tìm các binding thuộc cùng một đường truy cập. Trong query DHCPv4, `ciaddr` (hoặc trường/options dành cho loại định danh đang tra) là khóa cần tìm. `giaddr` được đặt thành địa chỉ relay để server gửi câu trả lời về đó; riêng trong Lease Query, nó **không** chọn pool như khi relay chuyển tiếp yêu cầu xin lease.

| Phản hồi DHCPv4 | Ý nghĩa | Relay nên suy ra gì? |
| --- | --- | --- |
| `DHCPLEASEACTIVE` | Server có binding và lease hiện còn hiệu lực; phản hồi có thể kèm định danh client, thông tin relay đã lưu và các tham số lease như T1/T2. | Có thể dựng lại binding cục bộ theo dữ liệu server trả về. |
| `DHCPLEASEUNASSIGNED` | Server quản lý địa chỉ được hỏi nhưng hiện không có lease hoạt động cho địa chỉ đó. Phản hồi này chỉ dùng cho query theo IP. | Địa chỉ này không có lease hoạt động theo dữ liệu của server trả lời. |
| `DHCPLEASEUNKNOWN` | Server không có thông tin đủ chắc chắn về địa chỉ/client được hỏi. | Không được coi câu trả lời này là bằng chứng địa chỉ đang rảnh; có thể cần hỏi server khác có thẩm quyền. |
| Không có phản hồi | Gói hoặc câu trả lời có thể bị mất, server quá tải, hoặc server không hỗ trợ Lease Query. | Đây không phải một trạng thái lease. Thử lại có backoff, tránh dồn query lên server. |

Với query theo IP, DHCPv4 phân biệt rõ “server quản lý địa chỉ nhưng không có lease hoạt động” với “server không biết binding”. Khác biệt này ngăn relay xóa nhầm một binding chỉ vì đã hỏi nhầm server. Khi có nhiều server lưu trạng thái liên quan, requestor phải xử lý câu trả lời theo nguồn và độ mới của dữ liệu thay vì nhận câu đầu tiên là sự thật duy nhất.

DHCPv6 cũng có Lease Query nhưng dùng message và định danh riêng: request `LEASEQUERY` tra theo địa chỉ IPv6 hoặc DUID, có thể kèm `link-address` để chỉ rõ link. Server trả `LEASEQUERY-REPLY` với `Client Data`, thường gồm DUID, địa chỉ/prefix và thời điểm client giao dịch gần nhất; dữ liệu có thể chứa prefix được ủy quyền. Nếu cùng một DUID xuất hiện trên nhiều link, server có thể trả danh sách link để requestor hỏi lại từng link thay vì gộp nhầm các binding. Lease Query DHCPv6 cũng chỉ đọc dữ liệu, không thay đổi binding.

Query đơn phù hợp khi relay vừa nhìn thấy một client mà bảng của nó chưa có binding. Nếu relay vừa khởi động lại và cần dựng lại hàng nghìn binding trước khi có traffic, chờ từng client xuất hiện sẽ chậm và không bảo đảm phát hiện hết client. **Bulk Leasequery** dùng TCP để hỏi theo Relay ID, link hoặc Remote ID và nhận một luồng gồm nhiều binding. Với DHCPv6, server gửi `LEASEQUERY-REPLY` đầu tiên, các binding tiếp theo trong `LEASEQUERY-DATA`, rồi kết thúc nhóm bằng `LEASEQUERY-DONE`; transaction ID giúp ghép các phần của cùng một query. DHCPv4 có biến thể Bulk riêng, nên tên message và chi tiết framing không được suy ra từ luồng DHCPv6. DHCPv4 Active Leasequery mở rộng mô hình để requestor nhận cập nhật binding liên tục qua kết nối dài hạn.

Bulk/Active Leasequery là dịch vụ đồng bộ trạng thái cho hạ tầng, không phải một cách khác để client xin cấu hình mạng. Binding có thể tiết lộ quan hệ giữa địa chỉ, định danh client và vị trí truy cập; server nên giới hạn requestor/query type được phép. Các luồng TCP này cần ở trên mạng được bảo vệ hoặc qua cơ chế bảo vệ ngoài giao thức khi đi qua mạng không tin cậy. Hỗ trợ còn tùy server, relay và phiên bản; một message hợp lệ không bảo đảm mọi triển khai đều bật tính năng.

## Một lease tám giờ đi qua T1 và T2

Giả sử server cấp lease tám giờ và không gửi giá trị T1/T2 riêng. RFC 2131 dùng các mốc mặc định gần 4 giờ và 7 giờ; server có thể chọn mốc khác, còn một lượng *fuzz* giúp tránh đồng bộ tải.

| Thời điểm | Trạng thái client | Gói đi đâu? | Điều kiện tiếp theo |
| --- | --- | --- | --- |
| Sau ACK | **BOUND** | Client cấu hình địa chỉ và theo dõi hạn lease. | Tới T1 thì bắt đầu renewal. |
| T1 ≈ 4 giờ | **RENEWING** | DHCPREQUEST thường unicast tới server đã cấp lease. | ACK gia hạn và đặt lại mốc; NAK yêu cầu client ngừng dùng cấu hình hiện tại; im lặng thì tiếp tục thử. |
| T2 ≈ 7 giờ | **REBINDING** | DHCPREQUEST broadcast để server phù hợp khác có thể gia hạn. | ACK gia hạn; nếu hết hạn trước ACK, client phải bỏ địa chỉ. |
| Hết 8 giờ | Không còn lease hợp lệ | Client không được tiếp tục gửi như thể địa chỉ vẫn thuê. | Quay lại quy trình cấu hình. |

Ba sự kiện không giống nhau: **một ACK bị mất** khiến client tiếp tục retry; **NAK** là thông báo rõ rằng địa chỉ/request hiện tại không còn được chấp nhận; **lease expiry** là lúc quyền dùng địa chỉ thuê kết thúc nếu chưa được gia hạn. NAK thường khiến client quay lại INIT và tìm lease mới; nó không phải một tên khác cho timeout.

DHCPv6 cũng dùng T1/T2 trong Identity Association (IA) để client renew với server rồi rebind nếu cần. Địa chỉ/prefix được cấp có preferred lifetime và valid lifetime riêng. Không nên suy ra rằng T1/T2 DHCPv4, T1/T2 DHCPv6 và lifetime của từng địa chỉ là cùng một bộ đếm.

## Server có thể chủ động yêu cầu client làm mới cấu hình

Bình thường client tự bắt đầu renewal khi tới T1. Nếu quản trị viên cần cập nhật cấu hình trước mốc đó — chẳng hạn đổi DNS hoặc đánh lại địa chỉ — server có thể yêu cầu một client cụ thể mở lại trao đổi DHCP. Hai phía phải hỗ trợ extension này; nó không thay chu kỳ T1/T2 hay quy trình DHCP thông thường. Message yêu cầu chỉ kích hoạt một trao đổi mới; thông tin cấu hình thực tế vẫn nằm trong ACK/Reply sau đó.

Với DHCPv4, **DHCPFORCERENEW** là message type 9 được server gửi unicast tới client đang dùng lease. Client chuyển sang RENEWING và gửi DHCPREQUEST theo quy trình renewal bình thường. Server có thể ACK để gia hạn lease và trả các option hiện hành; nếu địa chỉ cũ không còn được chấp nhận, server gửi NAK, client ngừng dùng địa chỉ đó, quay về INIT rồi gửi DISCOVER để xin cấu hình mới. Client dùng địa chỉ cấu hình thủ công nhưng từng hỏi option bằng DHCPINFORM thì gửi INFORM mới; nó không được dùng option DHCP để ghi đè cấu hình thủ công. Nếu FORCERENEW bị mất, server retransmit với exponential backoff và giới hạn số lần thử.

FORCERENEW có thể buộc client bỏ cấu hình đang dùng, nên RFC 3203 yêu cầu xác thực message bằng DHCP Authentication; client phải bỏ qua message không qua xác thực. Điều này cũng không làm cơ chế miễn nhiễm DoS: kẻ tấn công có thể gửi nhiều message giả khiến client tốn tài nguyên xác thực.

Với DHCPv6, server gửi **RECONFIGURE** unicast tới client đã đồng ý nhận loại yêu cầu này. Client báo sự đồng ý bằng option **Reconfigure Accept**; nếu option vắng mặt, mặc định client không chấp nhận RECONFIGURE. Option **Reconfigure Message** bên trong RECONFIGURE chỉ định trao đổi kế tiếp là Renew, Rebind hay Information-request. Client gửi message đó; server trả địa chỉ, prefix hoặc option cấu hình trong Reply. RECONFIGURE tự nó không mang cấu hình mới và client không được bỏ các lease hiện có chỉ vì vừa nhận message này.

RFC 9915 bắt buộc xác thực DHCPv6 RECONFIGURE bằng Reconfiguration Key Authentication Protocol (RKAP). Server gửi khóa 128 bit trong lần trao đổi ban đầu; về sau server tạo HMAC-MD5 và giá trị chống replay cho RECONFIGURE. Nếu kẻ nghe lén lấy được khóa từ lần trao đổi ban đầu, lớp bảo vệ đó có thể bị phá; message giả còn có thể ép client liên tục hỏi lại server. Vì vậy, chỉ bật luồng reconfigure có chủ đích, giới hạn server được tin và tính đến khả năng các phiên đang chạy bị gián đoạn khi địa chỉ hoặc route đổi.

## Option cấu hình không phải lệnh bắt buộc cho host

DHCP option có thể mang router, DNS resolver, domain search list, NTP, MTU hay classless static route. Client có thể bỏ qua option không hiểu, bị policy cục bộ ghi đè, hoặc xử lý nó khác theo hệ điều hành. Vì vậy, kiểm tra OFFER/ACK trong packet capture cho biết server đã gửi gì; kiểm tra route, resolver và interface trên host mới cho biết host thực sự áp dụng gì.

DHCPv6 có Option Request để client nêu loại thông tin mình muốn nhận. Server chỉ trả các option được hỗ trợ và được cấu hình. Với IPv6, RA còn có thể tự mang DNS resolver/search list; DHCPv6 không phải nguồn duy nhất của mọi tham số. [IPv6 SLAAC, DHCPv6 và vòng đời địa chỉ](/vi/notes/network/dhcpv6-slaac-and-address-lifecycle/) phân biệt rõ từng nguồn.

## Ranh giới tin cậy và lỗi thường gặp

DHCPv4 mặc định không chứng minh rằng phản hồi đến từ server được phép. Rogue server có thể cấp gateway hoặc DNS sai; DHCP starvation có thể làm cạn pool bằng nhiều yêu cầu giả. Trên switch, **DHCP snooping** có thể chỉ cho phép phản hồi server từ các port được cấu hình tin cậy, đồng thời tạo binding table để các cơ chế kiểm tra khác sử dụng. Nó chỉ bảo vệ phạm vi switch/VLAN nơi được bật và phụ thuộc cấu hình trust đúng; nó không biến MAC hay relay ID thành danh tính mật mã.

Để hình dung cơ chế, hãy xem một access switch có port `Gi1/0/8` nối client và `Gi1/0/48` nối về hạ tầng DHCP. Giả sử snooping đã bật trên VLAN 20, port client được đặt **untrusted**, còn đường về server/relay được đặt **trusted**. Trong mô hình này, switch xét message DHCP dựa trên port **đưa gói vào switch**; nhãn trusted là quyết định cấu hình của quản trị viên, không phải bằng chứng mật mã trong gói.

| Bước | Gói vào switch ở đâu? | Điều switch có thể làm trong mô hình snooping |
| --- | --- | --- |
| Client gửi `DISCOVER` | `Gi1/0/8`, untrusted | Cho phép yêu cầu client hợp lệ đi về relay/server; có thể áp dụng kiểm tra hoặc giới hạn tốc độ tùy triển khai. |
| Server gửi `OFFER` rồi `ACK` | `Gi1/0/48`, trusted | Cho phản hồi từ phía hạ tầng đi tới client. Một `OFFER` đi vào từ port client untrusted thường bị chặn để hạn chế rogue server. |
| Lease được xác nhận là `192.0.2.25` | Quan sát trao đổi DHCP trong VLAN 20 | Một số switch ghi binding gồm địa chỉ IP, MAC, VLAN, port và thời hạn lease. Trường được lưu và thời điểm thêm/xóa phụ thuộc thiết bị. |
| Host gửi ARP hoặc IP sau đó | `Gi1/0/8`, untrusted | Snooping tự nó không kiểm tra mọi gói ARP/IP. Nếu được bật riêng, DAI có thể so ARP với binding; IP Source Guard có thể giới hạn địa chỉ nguồn IP theo binding. |

Binding table là dữ liệu quan sát được từ các lease DHCP, không phải danh sách mọi máy trong mạng. Thiết bị đặt IP tĩnh có thể không có binding động; để kiểm tra chúng, thiết kế có thể cần binding tĩnh, ARP ACL hoặc cơ chế khác tùy switch. Nếu bảng mất sau khi switch khởi động lại, những cơ chế phụ thuộc vào nó có thể chặn nhầm traffic hợp lệ cho tới khi trạng thái được khôi phục hoặc học lại. Hãy kiểm tra hành vi persistence và xử lý host tĩnh trong tài liệu đúng model/phần mềm; đây không phải quy tắc đồng nhất của DHCP.

Ranh giới trust quyết định cả bảo vệ lẫn khả năng kết nối. Nếu port client bị đặt trusted, DHCP server giả ở port đó có thể vượt qua kiểm tra port-level; nếu đường phản hồi server/relay bị đặt untrusted, server hợp lệ có thể bị chặn. Vì thế cần lần theo hướng gói thực tế qua từng switch, VLAN và relay, rồi kiểm tra binding được học đúng interface. Lọc theo MAC hoặc Circuit ID vẫn không xác thực con người hay thiết bị bằng mật mã: MAC có thể bị đổi, còn Circuit ID chỉ đáng tin khi switch/relay tạo và bảo vệ metadata đó.

Trong IPv6, rogue RA là một rủi ro riêng vì RA có thể quảng bá router mặc định và prefix. DHCPv6 filtering không thay RA Guard; cả hai cần được thiết kế theo trust boundary của access network. Không có một option DHCP nào tự chứng minh rằng gateway, DNS hay server khác an toàn.

Trên đoạn relay–server, [RFC 8213](https://www.rfc-editor.org/rfc/rfc8213.html) quy định hỗ trợ IPsec mã hóa cho DHCPv4 relay–server và các hop relay–relay/relay–server của DHCPv6, đồng thời khuyến nghị operator bật cơ chế này. Đây là bảo vệ theo từng hop hạ tầng; nó không tự bảo vệ đoạn host–relay đầu tiên.

Khi client không nhận lease, đi theo đường gói theo thứ tự: link/VLAN → relay nhận DISCOVER → `giaddr` hoặc DHCPv6 `link-address` → server nhận → pool còn địa chỉ → OFFER/ADVERTISE quay về relay → client gửi REQUEST → server ACK. Nếu có IP nhưng không truy cập được, kiểm tra route, neighbor, DNS và MTU như các vấn đề riêng.

## Tự kiểm tra

**Client gửi DHCPDISCOVER mà server không thấy. Nên kiểm tra gì trước?** Xác nhận client và relay cùng đúng VLAN/link; sau đó kiểm tra relay/helper, địa chỉ đích server, firewall, và trường xác định subnet (`giaddr` hoặc thông tin relay DHCPv6).

**Client nhận một ACK renewal sau T1. Nó cần chờ tới T2 để broadcast không?** Không. ACK gia hạn lease và client quay lại trạng thái BOUND theo thời hạn mới. T2 chỉ có ý nghĩa khi renewal chưa thành công.

**Option 82 nói Circuit ID là `port 7`. Có thể xem đó là xác thực client không?** Không. Đó là metadata do relay/access network cung cấp. Nó chỉ có ý nghĩa nếu nguồn relay và đường truyền metadata được tin cậy, và policy server diễn giải nó đúng.

**Option 90 đã xác thực DHCP client–server. Server có thể dựa vào đó để tin Circuit ID trong Option 82 không?** Không. Client–server MAC không bao phủ dữ liệu relay thêm vào; relay và server cần xác thực Option 82 riêng, chẳng hạn RFC 4030 Authentication suboption.

**Binding table ghi `192.0.2.25` cho MAC của client ở VLAN 20, nhưng client phát ARP nói IP đó thuộc MAC khác. DHCP snooping có tự chặn ARP không?** Không nhất thiết. Snooping tạo dữ liệu cho lease; DAI là cơ chế riêng có thể kiểm tra cặp IP–MAC bằng binding đó nếu đã được bật và áp dụng trên đúng VLAN/port.

**Relay hỏi DHCPLEASEQUERY theo IP và nhận `DHCPLEASEUNKNOWN`. Có thể xóa binding rồi xem IP đó là rảnh không?** Không. `UNKNOWN` có nghĩa server này không xác nhận được binding; nó khác `UNASSIGNED`, vốn nói server có thẩm quyền quản lý IP nhưng hiện không có lease hoạt động. Relay cần xem xét nguồn server hoặc hỏi server có thẩm quyền khác.

**Relay khởi động lại và cần dựng lại hàng nghìn binding trước khi client gửi traffic. Nên đợi từng gói để query từng địa chỉ không?** Không. Nếu hai phía hỗ trợ, dùng Bulk Leasequery theo Relay ID/link/Remote ID để lấy nhiều binding qua TCP; query đơn chỉ phục hồi binding khi đã có khóa cụ thể. Với DHCPv6, chờ `LEASEQUERY-DONE` để biết luồng trả lời cho transaction đó đã kết thúc.

**LDRA không có địa chỉ IP và đặt `link-address=::`. Server dựa vào đâu để trả lời đúng cổng client?** LDRA đưa `Interface-ID` của cổng vào `RELAY-FORW`; server echo giá trị đó trong `RELAY-REPL`, rồi LDRA dùng nó để gửi message đã gỡ bọc về đúng interface. Đây là định tuyến trong access switch ở Layer 2, không phải quyết định chọn subnet bằng `link-address`.

**Server DHCPv6 muốn đổi DNS cho client nhưng giữ nguyên các lease địa chỉ. Gửi RECONFIGURE đã truyền DNS mới cho client chưa?** Chưa. RECONFIGURE chỉ chọn trao đổi kế tiếp — trong trường hợp này là Information-request. Client hỏi lại server, rồi Reply mới mang option DNS hiện hành; các lease đang dùng vẫn còn nguyên trừ khi server trả một thay đổi riêng cho chúng.

## Nguồn chuẩn

[RFC 2131: DHCPv4](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 3046: Relay Agent Information option](https://www.rfc-editor.org/rfc/rfc3046.html), [RFC 3118: xác thực message DHCP](https://www.rfc-editor.org/rfc/rfc3118.html), [RFC 4030: xác thực Option 82 giữa relay và server](https://www.rfc-editor.org/rfc/rfc4030.html), [RFC 6221: DHCPv6 Lightweight Relay Agent](https://www.rfc-editor.org/rfc/rfc6221.html), [Internet-Draft DHCPv4 Layer 2 Relay đã hết hạn](https://datatracker.ietf.org/doc/html/draft-ietf-dhc-l2ra-06), [RFC 4388: DHCPv4 Lease Query](https://www.rfc-editor.org/rfc/rfc4388.html), [RFC 6148: query DHCPv4 theo Remote ID](https://www.rfc-editor.org/rfc/rfc6148.html), [RFC 5007: DHCPv6 Leasequery](https://www.rfc-editor.org/rfc/rfc5007.html), [RFC 5460: DHCPv6 Bulk Leasequery](https://www.rfc-editor.org/rfc/rfc5460.html), [RFC 6926: DHCPv4 Bulk Leasequery](https://www.rfc-editor.org/rfc/rfc6926.html), [RFC 7724: Active DHCPv4 Lease Query](https://www.rfc-editor.org/rfc/rfc7724.html), [RFC 3203: DHCPv4 FORCERENEW](https://www.rfc-editor.org/rfc/rfc3203.html), [RFC 8213: bảo vệ relay–server bằng IPsec](https://www.rfc-editor.org/rfc/rfc8213.html), [RFC 9915: DHCPv6 hiện hành](https://www.rfc-editor.org/rfc/rfc9915.html), [hướng dẫn Cisco Catalyst 9000 về DHCP Snooping](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/sec-crypto/fhs-sisf/fhs-and-sisf-configuration-guide/dhcp-snooping.pdf) và [DAI/IP Source Guard](https://www.cisco.com/c/en/us/support/docs/switches/lan-switch-software/222274-troubleshoot-dynamic-arp-inspection-dai.html). Hai tài liệu Cisco mô tả triển khai cụ thể; trust mặc định, trường binding, xử lý IP tĩnh và persistence có thể khác theo model/phần mềm.

## Đọc tiếp

Trong IPv6, RA, SLAAC và DHCPv6 có thể cùng tham gia cấu hình một interface; bước kế tiếp là tách rõ mỗi bên cung cấp loại thông tin nào.

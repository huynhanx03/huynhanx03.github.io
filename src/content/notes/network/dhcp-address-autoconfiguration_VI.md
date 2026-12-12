---
title: "DHCP và tự cấu hình địa chỉ mạng"
category: "Network"
tags: ["network", "dhcp", "ipv4", "ipv6"]
description: "Theo dõi cách host nhận cấu hình IPv4, gia hạn lease, tự cấu hình khi thiếu DHCP và phối hợp DHCP với DNS."
updated: 2026-10-29
translationKey: "network/dhcp-address-autoconfiguration"
---

Khi một máy vừa nối vào mạng, nó chưa biết địa chỉ IP, subnet, gateway hay máy chủ DNS cần dùng. Nếu quản trị viên phải nhập riêng các giá trị đó trên từng máy, việc đổi mạng hoặc thay đổi hạ tầng sẽ rất dễ để lại cấu hình cũ. **DHCP** giải quyết bài toán này bằng cách để máy chủ cấp cấu hình theo một khoảng thời gian gọi là *lease*.

Ta sẽ theo dấu một máy mới vào mạng từ lúc chưa có địa chỉ, xem vì sao một OFFER chưa đủ để dùng địa chỉ, rồi theo dõi điều xảy ra khi lease sắp hết hạn. Cuối bài, ta nối mô hình đó với IPv4 link-local, IPv6 SLAAC và DNS.

## Một DHCPv4 lease được thương lượng ra sao?

Giả sử máy khách vừa nối vào subnet `10.42.0.0/24`. Máy chưa có địa chỉ nên gửi DHCPDISCOVER từ `0.0.0.0:68` tới địa chỉ broadcast, cổng UDP 67. Hai máy chủ cùng nghe được yêu cầu và lần lượt đưa ra các đề nghị:

| Bước | Thông điệp | Điều xảy ra trong ví dụ |
| --- | --- | --- |
| 1 | **DISCOVER** | Client tìm máy chủ DHCP; `xid` đánh dấu giao dịch đang chờ. |
| 2 | **OFFER** | Server A đề nghị `10.42.0.37`; Server B đề nghị `10.42.0.52`. Mỗi offer có thể kèm thời hạn lease và các option. |
| 3 | **REQUEST** | Client broadcast lựa chọn `10.42.0.37` và Server Identifier của A. Các server khác biết client đã chọn offer nào. |
| 4 | **ACK** | Server A xác nhận binding và lease. Sau khi kiểm tra địa chỉ không bị trùng, client có thể cấu hình địa chỉ cùng các tham số được chấp nhận. |

Một OFFER chỉ là đề nghị. Client chưa nên xem địa chỉ là của mình cho tới khi server xác nhận bằng ACK. Nếu server không còn có thể cấp địa chỉ đã yêu cầu, nó có thể trả NAK; client khi đó phải quay lại quy trình phù hợp thay vì tiếp tục dùng địa chỉ cũ theo suy đoán.

Trong một số mạng, client và server cùng hỗ trợ **Rapid Commit** thì có thể hoàn tất bằng DISCOVER → ACK, bỏ bước OFFER → REQUEST. Server phải commit binding ngay trong ACK; client vẫn cần kiểm tra cấu hình và phát hiện địa chỉ trùng. Cách này giảm một lượt trao đổi nhưng làm thay đổi trade-off khi nhiều server cùng cấp lease, nên không phải default của mọi mạng.

## Đọc header BOOTP trong một gói DHCPv4

DHCPv4 giữ lại phần header cố định 236 byte của BOOTP rồi mở rộng phần cuối thành danh sách option. Các offset dưới đây tính từ byte đầu tiên của **message BOOTP/DHCP bên trong UDP**, không tính Ethernet, IP hay UDP header. Trước khi nhìn từng giá trị, hãy nhớ ba lớp thông tin riêng: header cho biết giao dịch và đường trả lời; các địa chỉ cho biết client đang ở trạng thái nào; option mới mang loại message DHCP và cấu hình được thương lượng.

| Byte | Trường | Ý nghĩa khi đọc packet capture |
| --- | --- | --- |
| 0 | `op` (1 byte) | `1` là BOOTREQUEST từ client; `2` là BOOTREPLY từ server. Đây là hướng request/reply của format BOOTP, **không** phải DISCOVER/OFFER/REQUEST/ACK. Loại message DHCP nằm ở option 53. |
| 1–2 | `htype`, `hlen` (mỗi trường 1 byte) | Loại phần cứng và số byte địa chỉ phần cứng có ý nghĩa. Ethernet thường là `htype=1`, `hlen=6`; không nên giả định mọi client đều dùng MAC Ethernet. |
| 3 | `hops` (1 byte) | Client khởi tạo bằng 0. Relay có thể dùng trường này khi chuyển tiếp qua nhiều chặng; xem cùng `giaddr` để biết yêu cầu đi qua relay. |
| 4–7 | `xid` (4 byte) | Mã giao dịch để client ghép phản hồi với yêu cầu đang chờ. Nó không phải bằng chứng xác thực và không bảo vệ giao dịch khỏi giả mạo. |
| 8–9 | `secs` (2 byte) | Số giây client đã chờ kể từ khi bắt đầu lấy địa chỉ hoặc gia hạn. |
| 10–11 | `flags` (2 byte) | Bit đầu tiên là cờ broadcast `B`; `0x8000` yêu cầu server/relay ưu tiên gửi phản hồi broadcast khi client chưa nhận được unicast. Các bit còn lại được dành riêng và phải bằng 0. |

| Byte | Trường | Câu hỏi trường này trả lời |
| --- | --- | --- |
| 12–15 | `ciaddr` (4 byte) | “Client hiện đang dùng địa chỉ nào?” Client thường điền trường này khi đã có địa chỉ và đang gia hạn/rebind; lúc xin cấu hình ban đầu nó thường bằng `0.0.0.0`. |
| 16–19 | `yiaddr` (4 byte) | “Địa chỉ nào đang được đề nghị/cấp cho client?” Tên cũ là *your IP address*. |
| 20–23 | `siaddr` (4 byte) | Địa chỉ máy chủ dùng ở bước bootstrap kế tiếp, chẳng hạn máy chủ cung cấp boot image. Đây **không** phải DHCP Server Identifier; Server Identifier là option 54. |
| 24–27 | `giaddr` (4 byte) | Địa chỉ IP của DHCP relay. Server dùng ngữ cảnh này để chọn mạng/pool phù hợp và gửi phản hồi về relay; relay tiếp tục chuyển cho client. Khi không có relay, trường thường bằng 0. |

| Byte | Trường | Ý nghĩa và giới hạn |
| --- | --- | --- |
| 28–43 | `chaddr` (16 byte) | Vùng chứa địa chỉ phần cứng của client; `hlen` cho biết bao nhiêu byte đầu có ý nghĩa. Với Ethernet, thường chỉ sáu byte đầu là MAC. DHCP Client Identifier, nếu được gửi, mới là khóa định danh giao dịch mà server phải dùng; nó có thể khác MAC. Cả hai đều là định danh, **không phải xác thực**. |
| 44–107 | `sname` (64 byte) | Tên server tùy chọn theo format BOOTP. DHCP có thể tái sử dụng vùng này làm nơi chứa option. |
| 108–235 | `file` (128 byte) | Tên file khởi động theo format BOOTP. DHCP cũng có thể tái sử dụng vùng này làm nơi chứa option. |
| Từ 236 | `options` (độ dài thay đổi) | Bắt đầu bằng magic cookie `63 82 53 63` (thập phân `99, 130, 83, 99`), sau đó là các option DHCP. Option thông thường có dạng code–length–value; Pad (`0`) và End (`255`) là marker một byte. Option 53 mang loại message như DISCOVER hoặc ACK. |

Vì `sname` và `file` nằm trong header cố định, một capture không phải lúc nào cũng chứa tên server và boot file ở đó. Nếu option 52 (*Option Overload*) báo giá trị `1`, vùng `file` chứa thêm option; giá trị `2` dùng vùng `sname`; giá trị `3` dùng cả hai. Khi đó phải giải mã các vùng này như phần nối tiếp của danh sách option, không đọc chúng như chuỗi văn bản. Đây là lý do cùng một offset có thể mang nghĩa khác nhau tùy option 52.

Thử đọc một DHCPDISCOVER mới từ client Ethernet: `op=1`, `htype=1`, `hlen=6`, `hops=0`; `xid` là mã mà client sẽ đối chiếu trong phản hồi; `ciaddr=0.0.0.0` vì client chưa có địa chỉ; `giaddr=0.0.0.0` vì gói chưa qua relay; `chaddr` có sáu byte MAC; cờ `B` có thể bật nếu client chưa nhận được unicast. Trong phần option, option 53 xác nhận đây là DISCOVER và các option khác có thể nêu tham số client muốn nhận. Nếu relay chuyển tiếp gói, hãy tìm `giaddr` khác 0; nếu muốn biết server nào được chọn, tìm option 54 chứ đừng suy ra từ `siaddr`.

Các option bổ sung ý nghĩa cho lease: subnet mask, router, DNS resolver, domain search list, thời hạn lease và danh sách tham số client muốn nhận. Một số option chuyên biệt còn đưa vị trí hoặc địa chỉ máy chủ để client hỏi dịch vụ khác. Chúng không phải tham số IP phổ quát, và mỗi nhóm làm một việc khác nhau.

## DHCP có thể giúp tìm vị trí và dịch vụ

Hãy tách hai câu hỏi: **DHCP đang gửi dữ liệu vị trí, hay chỉ chỉ cho client nơi cần hỏi tiếp?** Cũng đừng nhầm dịch vụ tra cứu địa điểm với dịch vụ hỗ trợ chuyển mạng di động.

| Nhu cầu | DHCP chuyển gì? | Bước tiếp theo và giới hạn |
| --- | --- | --- |
| Cho client biết vị trí | **LCI** có thể là tọa độ địa lý qua GeoConf/GeoLoc hoặc địa chỉ hành chính qua Civic Location. Bản tọa độ có datum và độ phân giải/độ không chắc chắn; bản civic có các thành phần như quốc gia, thành phố, đường và tòa nhà. Trường `what` cho biết dữ liệu mô tả client, thiết bị mạng gần client hay DHCP server. | Server có thể suy ra vị trí từ Circuit ID của relay và bản đồ cổng mạng, thay vì đọc GPS. Vì vậy, dữ liệu có thể mô tả nơi đường mạng kết thúc chứ không chắc là vị trí chính xác của người dùng. Độ chi tiết phải được đánh giá từ nguồn và thông tin sai số, không suy ra từ số chữ số tọa độ. |
| Tìm máy chủ cấp vị trí | Với HELD, DHCP cung cấp tên miền của access network. Client dùng quy trình U-NAPTR để tìm URI của **Location Information Server (LIS)**, rồi mới gửi yêu cầu vị trí bằng HELD. | DHCP ở đây chỉ giúp tìm LIS; nó không trực tiếp mang tọa độ hay địa chỉ civic trong option này. Đây là một đường khác với việc gửi LCI trực tiếp. |
| Tìm đúng dịch vụ theo vị trí | Option **LoST** cung cấp FQDN của máy chủ LoST. | Client gửi vị trí cùng định danh dịch vụ, chẳng hạn một service URN; LoST ánh xạ chúng sang một hay nhiều service URI và có thể trả vùng phục vụ. “Đúng nơi phục vụ” có thể theo ranh giới thẩm quyền, không nhất thiết là địa điểm gần nhất theo khoảng cách. DHCP không tự tìm bệnh viện hay gọi dịch vụ thay ứng dụng. |
| Khám phá dịch vụ chuyển mạng | **MoS** có thể cho client địa chỉ hoặc tên máy chủ Information, Event, Command của IEEE 802.21. **ANDSF** cung cấp địa chỉ máy chủ chứa chính sách khám phá/chọn mạng trong bối cảnh di động 3GPP. | Client hoặc giao thức tầng cao phải kết nối tới các máy chủ đó để lấy dữ liệu và quyết định tiếp. DHCP không tự đổi Wi‑Fi/cellular, điều khiển radio hay hoàn thành handoff. |

Ví dụ, relay nhận client ở cổng `building-A/floor-3/port-18` và chuyển Circuit ID cho DHCP server. Nếu quản trị viên đã lập bản đồ cổng, server có thể gửi thông tin vị trí tương ứng; client cũng có thể nhận tên máy chủ LIS hoặc LoST nếu nó yêu cầu và các thành phần hỗ trợ. Ứng dụng cần tra cứu dịch vụ sẽ gửi **vị trí + loại dịch vụ** tới LoST để nhận URI và vùng phục vụ. Đây là nhiều bước riêng: DHCP phân phối dữ liệu/điểm khám phá, còn ứng dụng liên hệ dịch vụ sau đó.

Vị trí là dữ liệu nhạy cảm. Gói DHCP không tự mã hóa thông tin này; địa chỉ Civic/GeoLoc và cả Relay ID có thể tiết lộ nơi client kết nối. Nguồn vị trí cũng có thể chỉ tới cổng hoặc vùng phủ Wi‑Fi, không phải vị trí chính xác của thiết bị. Chỉ nên phát dữ liệu cần thiết, giới hạn ai có thể quan sát hoặc thay đổi phản hồi, và kiểm tra độ chính xác cùng thời điểm cập nhật. Không xem việc nhận được LCI là bằng chứng hệ thống định vị đã đủ chính xác cho dịch vụ khẩn cấp.

Server có thể quản lý địa chỉ theo vài cách: **dynamic allocation** cho client mượn địa chỉ trong lease rồi có thể thu hồi; **automatic allocation** gán địa chỉ ổn định hơn từ pool theo policy; hoặc **manual allocation**, khi quản trị viên định sẵn địa chỉ còn DHCP chỉ chuyển các tham số khác. Tên gọi và hành vi cụ thể có thể khác giữa sản phẩm. Một reservation gắn định danh client với địa chỉ theo cấu hình server, nhưng không chứng minh thiết bị đã được xác thực.

## Lease hết hạn theo một timeline

Một địa chỉ DHCP không phải quyền sử dụng vĩnh viễn. Giả sử client được cấp lease tám giờ. Nếu server không đưa giá trị khác, RFC 2131 đề xuất T1 ở khoảng một nửa lease và T2 ở khoảng bảy phần tám:

1. **Trước T1:** client dùng địa chỉ đang có. Lease vẫn còn hiệu lực.
2. **Tại T1 (4 giờ trong ví dụ):** client thường gửi DHCPREQUEST unicast tới server đã cấp lease để xin gia hạn.
3. **Tại T2 (7 giờ):** nếu chưa gia hạn được, client chuyển sang *rebinding* và broadcast DHCPREQUEST để server DHCP phù hợp khác có thể trả lời.
4. **Khi ACK gia hạn:** server xác nhận lease mới; client cập nhật thời điểm hết hạn.
5. **Khi lease hết mà vẫn chưa có ACK:** client phải ngừng dùng địa chỉ thuê đó và quay lại quá trình lấy cấu hình.

T1/T2 thực tế có thể do server cung cấp, và các thời điểm được làm lệch nhẹ để nhiều client không đồng loạt hỏi server. Mất một phản hồi không đồng nghĩa lease lập tức mất hiệu lực; điều quyết định là client đang ở trạng thái nào và thời hạn lease còn bao lâu. Bài [DHCP relay, lease renewal và option](/vi/notes/network/dhcp-relay-renewal/) đi sâu vào từng trạng thái và đường đi của gói.

Không phải mọi thông điệp DHCP đều là một phần của DORA. **DHCPINFORM** xin thêm tham số mạng khi địa chỉ đã được cấu hình từ nguồn khác; **DHCPRELEASE** báo trả địa chỉ sớm; **DHCPDECLINE** báo địa chỉ nhận được có xung đột. Nếu một client đã có lease cũ nhưng khởi động lại, nó còn có thể kiểm tra và xin tiếp tục dùng địa chỉ đó thay vì bắt đầu như client hoàn toàn mới.

## Khi không có DHCPv4 server

Một host có thể tự chọn địa chỉ IPv4 link-local trong dải `169.254.1.0`–`169.254.254.255`; 256 địa chỉ đầu và cuối của `169.254.0.0/16` được dành riêng, không dùng để chọn địa chỉ host. Trước khi nhận địa chỉ, host dùng ARP để kiểm tra xung đột; việc theo dõi xung đột còn tiếp tục trong lúc sử dụng vì hai link riêng có thể được nối với nhau về sau. Nếu phát hiện địa chỉ trùng, host phải chọn địa chỉ khác. Link-local chỉ giao tiếp trên cùng link; nó không tự cung cấp default gateway, DNS hay đường đi tới Internet. Nếu mạng cần truy cập ra ngoài, hãy tìm nguyên nhân DHCP không hoạt động thay vì coi link-local là cấu hình đầy đủ.

## DHCP và DNS làm hai việc khác nhau

DHCP có thể nói cho client biết **dùng resolver nào** và search domain nào. Một hệ thống còn có thể phối hợp DHCP với DNS động để đăng ký bản ghi tên–địa chỉ khi lease được cấp, đổi hoặc thu hồi. FQDN option giúp client/server trao đổi tên đầy đủ và phân định bên nào cập nhật bản ghi; hệ thống thường cần quản lý cả bản ghi địa chỉ thuận (A/AAAA) và ngược (PTR). DNS UPDATE là thao tác thay đổi zone có điều kiện, không phải truy vấn DNS thông thường.

Hai việc này không tự xảy ra cùng nhau: nhận được option DNS không có nghĩa tên máy đã được đăng ký; có DHCP lease cũng không đảm bảo bản ghi cũ đã được xóa. Quản trị viên cần giới hạn ai được cập nhật zone, chọn nơi quản lý bản ghi thuận/ngược và xử lý bản ghi còn sót sau khi lease đổi. Xem [DNS update và quản lý zone](/vi/notes/network/dns-message-zones-and-updates/) để theo dõi riêng phần DNS.

## Khi cần xác thực message DHCPv4

DHCPv4 không tự chứng minh phản hồi đến từ server được phép. [RFC 3118](https://www.rfc-editor.org/rfc/rfc3118.html) định nghĩa Authentication option **90** để client và server có thể xác thực message bằng khóa bí mật đã chia sẻ trước. Với cơ chế *delayed authentication*, client yêu cầu dùng cơ chế này trong DISCOVER; server đưa thông tin xác thực vào OFFER; sau khi kiểm tra OFFER, client dùng cùng khóa khi gửi REQUEST, rồi kiểm tra ACK.

Trong cơ chế được RFC 3118 mô tả, option mang Protocol, Algorithm, Replay Detection Method (RDM), giá trị phát hiện phát lại, rồi thông tin xác thực. Protocol `1`, Algorithm `1` dùng HMAC-MD5; RDM `0` dùng bộ đếm tăng dần, thường có thể biểu diễn bằng timestamp. Trong message đã xác thực, Authentication Information gồm Secret ID 32 bit để chọn khóa và HMAC-MD5 128 bit. Receiver kiểm tra giá trị replay rồi tính lại MAC trên DHCP message; nó đặt trường MAC, `giaddr` và `hops` về 0 khi tính vì relay có thể thay đổi hai trường sau cùng. Nếu giá trị replay không hợp lệ hoặc MAC sai, message bị loại. Cơ chế này cho biết message có khớp với khóa đã cấu hình và có bị sửa hoặc phát lại theo replay counter hay không.

Đây là **xác thực và kiểm tra toàn vẹn, không phải mã hóa**: người quan sát mạng vẫn đọc được nội dung DHCP. Khóa phải được phân phối an toàn và quản lý cho từng client/server; RFC 3118 không giải quyết xác thực roaming giữa nhiều domain. Sách nêu hai lý do cơ chế này ít được dùng rộng rãi: phải phân phối khóa cho client và server, và option ra đời sau khi DHCP đã phổ biến. Client còn có thể chấp nhận message không xác thực tùy policy, nên sự hiện diện của option 90 không đồng nghĩa mạng đã bắt buộc mọi giao dịch phải qua kiểm tra. Cơ chế cũng không chặn mọi kiểu DoS; riêng DHCPDISCOVER chưa được bảo vệ bằng MAC trong mô hình này.

Relay có thể thay `giaddr`/`hops` và thêm Option 82 sau khi client gửi request. Vì vậy, các trường relay này không nằm trong phép kiểm tra MAC của RFC 3118. Xem [DHCP relay, lease renewal và option](/vi/notes/network/dhcp-relay-renewal/) để phân biệt xác thực giữa client–server với xác thực metadata trên đoạn relay–server.

## IPv6 có nhiều nguồn cấu hình cùng lúc

Trong IPv6, host thường tự tạo địa chỉ link-local khi interface hoạt động, rồi học router mặc định và thông tin prefix qua Router Advertisement (RA). Prefix trong RA có thể cho phép **SLAAC** tạo địa chỉ; DHCPv6 có thể cấp địa chỉ/prefix theo trạng thái (*stateful*) hoặc chỉ bổ sung tham số mạng (*stateless*). DNS có thể đến từ DHCPv6 hoặc từ tùy chọn DNS trong RA. Các nguồn này có thể cùng tồn tại.

DHCPv6 không thay RA để thông báo default router. Cờ M/O trong RA giúp báo mô hình DHCPv6, còn cờ A/L của từng prefix lần lượt nói prefix có thể dùng cho SLAAC và cho quyết định địa chỉ nào ở cùng link. Chi tiết về địa chỉ, lifetimes, DAD và Prefix Delegation nằm trong [IPv6 SLAAC, DHCPv6 và vòng đời địa chỉ](/vi/notes/network/dhcpv6-slaac-and-address-lifecycle/).

## Tự kiểm tra

**Hai server gửi OFFER khác nhau. Khi nào client biết offer nào đã được chọn?** Khi nó broadcast REQUEST chứa Server Identifier và địa chỉ được yêu cầu. REQUEST cho các server khác biết họ không được chọn; server được chọn vẫn cần gửi ACK.

**Client mất liên lạc với server đúng lúc T1. Nó phải bỏ địa chỉ ngay không?** Không. Lease còn hiệu lực trong lúc client thử renewal; tại T2 nó rebinding. Chỉ khi lease hết mà chưa gia hạn, client mới phải ngừng dùng địa chỉ thuê.

**Nhận được DNS resolver qua DHCP có chứng minh hostname đã đăng ký trong DNS?** Không. Cấu hình resolver và cập nhật bản ghi DNS là hai việc riêng.

**Option 90 có làm nội dung DHCP trở nên bí mật không?** Không. HMAC xác thực message và kiểm tra toàn vẹn; nó không mã hóa payload.

**Option 90 có xác thực Circuit ID trong Option 82 không?** Không. RFC 3118 loại metadata relay khỏi phép MAC; relay và server cần một cơ chế riêng như Authentication suboption của RFC 4030.

**DHCP reply có tên máy chủ LoST và tọa độ. Ứng dụng gửi gì tới LoST?** Ứng dụng gửi vị trí cùng định danh dịch vụ cần tìm. DHCP chỉ cung cấp dữ liệu vị trí và cách tìm máy chủ LoST; DHCP không tự thực hiện phép ánh xạ.

**Tọa độ có sáu chữ số thập phân có chứng minh vị trí chính xác tới mét không?** Không. Cần xét độ phân giải/độ không chắc chắn trong cách mã hóa và nguồn đã tạo ra vị trí. Viết thêm chữ số không làm phép đo ban đầu chính xác hơn.

## Nguồn chuẩn

[RFC 2131: DHCPv4](https://www.rfc-editor.org/rfc/rfc2131.html), [RFC 3118: xác thực message DHCP](https://www.rfc-editor.org/rfc/rfc3118.html), [RFC 4039: DHCPv4 Rapid Commit](https://www.rfc-editor.org/rfc/rfc4039.html), [RFC 3927: IPv4 link-local](https://www.rfc-editor.org/rfc/rfc3927.html), [RFC 5227: IPv4 Address Conflict Detection](https://www.rfc-editor.org/rfc/rfc5227.html), [RFC 6225: tọa độ GeoConf/GeoLoc](https://www.rfc-editor.org/rfc/rfc6225.html), [RFC 4776: địa chỉ Civic](https://www.rfc-editor.org/rfc/rfc4776.html), [RFC 5985: giao thức HELD](https://www.rfc-editor.org/rfc/rfc5985.html), [RFC 5986: khám phá LIS](https://www.rfc-editor.org/rfc/rfc5986.html), [RFC 5222: giao thức LoST](https://www.rfc-editor.org/rfc/rfc5222.html), [RFC 5223: khám phá máy chủ LoST qua DHCP](https://www.rfc-editor.org/rfc/rfc5223.html), [RFC 5678: khám phá dịch vụ MoS](https://www.rfc-editor.org/rfc/rfc5678.html), [RFC 6153: khám phá máy chủ ANDSF](https://www.rfc-editor.org/rfc/rfc6153.html), [RFC 7819: quyền riêng tư trong DHCP](https://www.rfc-editor.org/rfc/rfc7819.html), [RFC 7824: quyền riêng tư trong DHCPv6](https://www.rfc-editor.org/rfc/rfc7824.html), [RFC 2136: DNS UPDATE](https://www.rfc-editor.org/rfc/rfc2136.html), [RFC 4702: FQDN option cho DHCPv4](https://www.rfc-editor.org/rfc/rfc4702.html), và [RFC 4704: FQDN option cho DHCPv6](https://www.rfc-editor.org/rfc/rfc4704.html).

## Đọc tiếp

Nếu server nằm ngoài subnet client, DHCP relay chuyển giao dịch qua router mà không biến broadcast thành broadcast toàn mạng.

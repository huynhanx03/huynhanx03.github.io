---
title: "Một máy, một cụm hay database được quản lý?"
category: "Database"
tags: ["database", "architecture", "cloud", "storage"]
description: "Phân biệt cách triển khai database với cách tổ chức compute và storage; theo dõi điều gì còn sống khi máy, đĩa hoặc mạng gặp sự cố."
updated: 2026-11-05
translationKey: "database/database-deployment-and-cloud-storage"
---

Một ứng dụng bán hàng có thể chạy PostgreSQL trên máy ảo, dùng đĩa mạng do nhà cung cấp quản lý, rồi thuê một dịch vụ khác để tự động sao lưu. Ta có thể gọi cách chạy đó là “database trên cloud”, nhưng cụm từ này chưa nói rõ database nằm trong tiến trình nào, ai chịu trách nhiệm vận hành, hay bản dữ liệu bền đang ở đâu.

Ba câu hỏi ấy có liên quan nhưng không đồng nghĩa. Nếu trộn chúng lại, ta dễ tưởng database được quản lý thì dữ liệu tự an toàn, hoặc nhiều máy cùng nhìn thấy một ổ đĩa thì tự động có thể ghi an toàn. Trong bài này, **compute** là CPU và RAM đang chạy query; **storage** là nơi giữ dữ liệu ngoài các cache có thể mất. **Failure domain** là nhóm thành phần có thể cùng bị ảnh hưởng bởi một sự cố — chẳng hạn một process, một máy, một vùng trung tâm dữ liệu hoặc một kết nối mạng. Bài này tách từng lớp rồi theo một đơn hàng qua ba cách bố trí để xem mỗi lựa chọn đổi điều gì.

## Phân biệt cách ứng dụng kết nối, cách vận hành và nơi dữ liệu nằm

Hãy xem kiến trúc database qua ba trục độc lập:

| Câu hỏi | Các lựa chọn thường gặp | Điều cần xác định |
| --- | --- | --- |
| Ứng dụng gọi database thế nào? | Thư viện nhúng cùng tiến trình; hoặc tiến trình database riêng qua kết nối | Ranh giới giao tiếp, lỗi và quyền truy cập |
| Ai vận hành database? | Đội của mình tự cài đặt; hoặc nhà cung cấp quản lý một phần/vận hành dịch vụ | Việc nào được tự động hóa, việc nào vẫn thuộc trách nhiệm của mình |
| Compute đọc ghi vào storage nào? | RAM và đĩa cục bộ; đĩa khối qua mạng; hệ thống file phân tán; object store hoặc storage chuyên dụng | Dữ liệu nào là bản gốc bền, dữ liệu nào chỉ là cache, và I/O đi qua những thành phần nào |

**Embedded** mô tả database được gọi như thư viện trong cùng tiến trình ứng dụng. **Client/server** mô tả ứng dụng và database chạy thành các tiến trình riêng, thường giao tiếp qua mạng. Đây là trục về ranh giới tiến trình; tự host hay dùng dịch vụ quản lý là trục về trách nhiệm vận hành. Một dịch vụ quản lý vẫn có thể chạy một engine kiểu client/server. Tương tự, đặt PostgreSQL lên máy ảo trong cloud không tự biến storage của nó thành object storage hay thành kiến trúc cloud-native.

Embedded database có thể phù hợp khi dữ liệu đủ nhỏ để nằm trên một máy và không có quá nhiều transaction chạy đồng thời. Chẳng hạn, ứng dụng di động thường lưu dữ liệu cục bộ bằng một database nhúng. Một hệ thống nhiều tenant cũng có thể dùng một database nhúng riêng cho từng tenant nếu dữ liệu của mỗi tenant nhỏ và hoàn toàn tách biệt; cách này không phù hợp nếu các query cần kết hợp dữ liệu giữa nhiều tenant. Đây là điều kiện để cân nhắc, không phải bảo đảm rằng embedded luôn nhanh hoặc dễ vận hành hơn client/server.

**Self-hosted** thường có nghĩa đội của mình chịu phần lớn công việc cài đặt, cấu hình, nâng cấp, theo dõi máy và xử lý sự cố. **Managed service** chuyển một phần công việc hạ tầng sang nhà cung cấp. Phạm vi chuyển giao tùy sản phẩm và hợp đồng: đội dùng dịch vụ vẫn cần hiểu truy vấn, schema, quyền truy cập, giới hạn tài nguyên, backup/restore và chi phí. “Managed” không có nghĩa là không còn phải vận hành.

Trong các sơ đồ sau, **WAL** (*write-ahead log*, nhật ký ghi trước) là nơi engine ghi lại thay đổi trước khi cập nhật các trang dữ liệu tương ứng; engine có thể dùng log để phục hồi sau crash. Một lần ghi WAL có bền hay không còn phụ thuộc vào lúc nào engine flush, nơi lưu log và cấu hình durability. Chi tiết thứ tự ghi thuộc bài recovery.

Dịch vụ quản lý có thể giúp bắt đầu nhanh hơn và tận dụng kinh nghiệm vận hành của nhà cung cấp. Đổi lại, ta thường ít kiểm soát phiên bản, cấu hình thấp tầng và thông tin bên trong máy; khi dịch vụ lỗi, cách điều tra còn tùy dữ liệu mà nhà cung cấp cho phép xem. Nếu dịch vụ thiếu tính năng, tăng giá hoặc bị ngừng, việc chuyển dữ liệu sang hệ khác có thể tốn kém. Trước khi chọn, hãy hỏi dịch vụ hỗ trợ export/restore ra sao, giới hạn/quota nào áp dụng, có quyền truy cập log và số liệu nào, và ai chịu từng bước khi có sự cố.

| Việc | Câu hỏi về trách nhiệm |
| --- | --- |
| Máy, đĩa, vá hệ điều hành, thay node | Nhà cung cấp làm phần nào; có điều kiện bảo trì hoặc thời gian gián đoạn nào? |
| Engine, backup, restore, failover | Tính năng nào được cung cấp, phải bật/cấu hình gì, và ai diễn tập khôi phục? |
| Query, schema, quyền dữ liệu, chi phí | Đội sử dụng vẫn cần kiểm soát những gì? Quota nào có thể chặn workload? |
| Chuyển nhà cung cấp hoặc tự host | Dữ liệu, backup, log và metadata có thể xuất ra định dạng nào, mất bao lâu để phục hồi ở nơi khác? |

Cloud thường tính phí theo mức tài nguyên dùng; điều này giảm việc tự mua capacity đỉnh nhưng biến một phần capacity planning thành theo dõi chi phí. Query lớn, lưu trữ nóng/lạnh và số lần gọi storage có thể tính tiền theo cách khác nhau. Một số dịch vụ còn dùng hạ tầng vật lý đa thuê khách (multi-tenant): việc chia sẻ giúp tận dụng máy tốt hơn, nhưng nhà cung cấp phải cô lập dữ liệu và tài nguyên của từng khách; tải của tenant khác có thể ảnh hưởng độ trễ nếu dịch vụ không cô lập hoàn toàn. Không nên suy ra dịch vụ cloud luôn rẻ hơn hoặc có mức cô lập giống hệt máy riêng.

## Ba cách đặt compute cạnh storage

Sơ đồ dưới đây là ba mô hình suy luận. Nó không khẳng định một sản phẩm cụ thể có đúng từng thành phần như vậy.

~~~mermaid
flowchart LR
  subgraph A["A. Một máy, đĩa cục bộ"]
    AppA["Ứng dụng"] --> DbA["Database process"]
    DbA <--> RamA["RAM / cache"]
    DbA <--> DiskA["SSD: WAL và data"]
  end
  subgraph B["B. Compute với block storage"]
    AppB["Ứng dụng"] --> DbB["Database process trên VM"]
    DbB <--> RamB["RAM / cache"]
    DbB <-->|"I/O qua mạng"| BlockB["Dịch vụ block storage"]
  end
  subgraph C["C. Compute tách khỏi storage"]
    AppC["Ứng dụng"] --> DbC["Database compute"]
    DbC <--> CacheC["RAM / SSD cache"]
    DbC <-->|"giao thức database"| StoreC["Storage service"]
    StoreC --> ObjC["Object store / tầng dữ liệu bền"]
  end
~~~

Ở mô hình A, CPU, RAM và ổ đĩa thuộc cùng một máy. Database có thể đọc cache trong RAM rồi ghi WAL và các trang dữ liệu xuống ổ cục bộ. Đường I/O ngắn và cấu trúc dễ hình dung, nhưng nếu máy cùng ổ đĩa bị mất thì bản dữ liệu trên máy đó cũng có thể mất. RAID (*redundant array of independent disks*) ghép nhiều ổ để tăng hiệu năng hoặc chịu được một số lỗi ổ, tùy cách cấu hình; nó không thay thế backup và không bảo vệ khỏi việc xóa nhầm dữ liệu được ghi hợp lệ.

Ở mô hình B, database vẫn chạy trên một máy tính toán, nhưng thiết bị mà hệ điều hành nhìn thấy là một block device do dịch vụ storage cung cấp qua mạng. Hệ điều hành có thể đặt filesystem lên block device đó và database tiếp tục dùng file như trên một máy truyền thống. Nếu máy ảo (*virtual machine*, VM) bị thay thế, volume có thể được gắn vào máy khác theo khả năng và quy trình của dịch vụ. Đổi lại, thao tác I/O phụ thuộc cả database, mạng và dịch vụ block. Một volume qua mạng không mặc nhiên cho phép hai database độc lập cùng ghi; việc gắn lại sau sự cố cũng cần chắc chắn rằng writer cũ — node đang giữ quyền ghi — không còn ghi nữa.

Ở mô hình C, tiến trình database không sở hữu một ổ đĩa bền gắn chặt với compute. Nó dùng một giao thức storage riêng để đọc và ghi dữ liệu; RAM hoặc SSD cục bộ có thể chỉ giữ cache. Nhiều compute có thể được cấp phát riêng với dung lượng lưu trữ, nhưng database vẫn phải điều phối transaction, metadata và quyền ghi. Tách hai loại tài nguyên giúp tăng compute mà không phải tăng storage tương ứng, hoặc giữ dữ liệu trong khi thay compute. Mỗi lần đọc ghi qua mạng vẫn có độ trễ, có thể phát sinh chi phí và cần xử lý khi storage hoặc đường mạng tạm thời không truy cập được.

## Shared-memory, shared-disk và shared-nothing

Ba tên gọi này mô tả cách các node chia sẻ hoặc sở hữu tài nguyên. Chúng giúp ta suy luận scale-out sẽ làm thay đổi điều gì.

| Kiến trúc | CPU và RAM | Nơi giữ dữ liệu | Điều được chia sẻ | Chi phí và giới hạn nổi bật |
| --- | --- | --- | --- | --- |
| **Shared-memory** | Nhiều core/thread trong một máy | Đĩa của máy đó | Các tiến trình/thread có thể truy cập cùng RAM | Dễ chia sẻ trạng thái trong một máy; bị giới hạn bởi trần của máy, tranh chấp và chi phí tăng nhanh ở cấu hình lớn |
| **Shared-disk** | Mỗi node có CPU và RAM riêng | Storage dùng chung qua mạng | Một tập dữ liệu/thiết bị lưu trữ | Tránh chia dữ liệu thành nhiều shard theo cách shared-nothing, nhưng cần phối hợp cache và quyền ghi; storage hoặc mạng chung có thể thành nút nghẽn |
| **Shared-nothing** | Mỗi node có CPU và RAM riêng | Mỗi node sở hữu một phần đĩa/dữ liệu | Không có RAM hay đĩa chung; node phối hợp qua mạng | Có thể cộng năng lực của nhiều node, nhưng cần chia dữ liệu, định tuyến, xử lý query/transaction nhiều shard và khôi phục replica |

**Scale-up** thêm CPU, RAM hoặc đĩa cho một node. Shared-memory cho phép các thread cùng dùng RAM, nhưng một máy lớn hơn không luôn xử lý được lượng tải tăng tương ứng: các core có thể tranh I/O, bộ nhớ hoặc một tài nguyên dùng chung, còn giá máy có thể tăng phi tuyến.

**Shared-disk** đặt compute trên nhiều máy nhưng cho chúng truy cập cùng storage, chẳng hạn qua NAS (*network-attached storage*), SAN (*storage area network*) hoặc một dịch vụ database-aware. Điều đó không có nghĩa mỗi máy được phép tự do sửa cùng file database. Engine cần protocol để khóa hoặc điều phối ghi, giữ cache nhất quán và phục hồi trạng thái. Kiến trúc dùng dịch vụ storage chuyên biệt có thể khác đáng kể một filesystem hay block device dùng chung; tên “shared-disk” một mình không cho biết khả năng scale hoặc semantics.

**Shared-nothing**, thường gắn với scale-out, chia dữ liệu cho các node; mỗi node có CPU, RAM và storage của mình. Ví dụ, đơn hàng có thể được chia theo `customer_id`. Khi chỉ tra một khách hàng, router có thể gửi query đến shard sở hữu khóa đó. Khi báo cáo cần tổng doanh thu toàn hệ thống, nhiều shard phải đọc phần của mình rồi gộp kết quả. Cách này tăng tổng năng lực khi workload chia được, nhưng đem thêm network hop, routing, rebalance, replica và các trường hợp transaction chạm nhiều node.

Khi dữ liệu lớn, kéo mọi dòng qua mạng về một máy rồi mới lọc thường tốn hơn gửi phép lọc hoặc phép tổng hợp tới node đang giữ dữ liệu. Vì vậy query engine thường cố xử lý gần nơi lưu trữ và chỉ trả các dòng cần thiết hoặc kết quả từng phần. Query toàn cụm vẫn phải truyền và gộp kết quả giữa shard; chi phí phụ thuộc lượng dữ liệu, phép toán và mạng thực tế.

Partitioning và replication giải quyết hai việc khác nhau. **Partitioning** chia tập dữ liệu thành các phần để nhiều node cùng xử lý. **Replication** giữ thêm bản sao để tăng khả năng phục vụ hoặc chịu lỗi. Một hệ thống có thể dùng cả hai, nhưng đặt nhiều bản sao trên cùng một máy không bảo vệ được khi máy đó mất; cần xét các bản sao nằm trong những failure domain nào và commit chỉ được xác nhận sau điều kiện gì. Bài replication sẽ đi sâu vào các bảo đảm này.

## Đĩa cục bộ, block storage, filesystem và object storage

Từ góc nhìn ứng dụng, chúng có thể đều được gọi là “chỗ lưu file”. Nhưng giao diện và cách truy cập khác nhau, nên không thể thay thế cho nhau mà không đổi database.

| Loại storage | Giao diện gần với ứng dụng | Khi phù hợp | Điều cần để ý |
| --- | --- | --- | --- |
| **Đĩa cục bộ** | Thiết bị block nằm trên máy; filesystem biến block thành file và thư mục | Engine truyền thống cần I/O gần compute | Có thể mất khả năng truy cập khi máy hỏng/thay thế; độ bền phụ thuộc thiết bị, write protocol và bản sao |
| **Block storage qua mạng** | Thiết bị block ảo mà hệ điều hành có thể format/mount | Chạy phần mềm hướng đĩa trên VM, hoặc cần volume sống độc lập với vòng đời compute | Mỗi I/O đi qua mạng; độ bền, snapshot, attach và quyền truy cập phụ thuộc cấu hình dịch vụ |
| **Distributed filesystem** | File/path API; bên dưới file được chia block và quản lý metadata trên nhiều node | Chia sẻ file lớn, có cache và truy cập qua các node | Metadata, cache, replication và semantics phụ thuộc implementation; filesystem tương thích API không nhất thiết giống nhau về hành vi |
| **Object storage** | API theo bucket/key, thường là `GET` và `PUT` cho object | Lưu object lớn, archive, hoặc làm tầng dữ liệu cho engine được thiết kế để dùng nó | Không phải filesystem POSIX: path thường là quy ước của key; cập nhật object có thể phải ghi lại; rename/ghi ngẫu nhiên không tương đương thao tác file |

**Block storage** đưa ra các block có địa chỉ để hệ điều hành và filesystem đọc ghi. Nó hữu ích khi muốn chạy database cũ trong máy ảo mà không cần database hiểu API storage riêng. Nhưng “network-attached” không đảm bảo một con số latency, durability hay khả năng attach đồng thời cho mọi nhà cung cấp. Những thuộc tính này phải được xác minh ở cấu hình thực tế.

**Distributed filesystem** thường chia file thành các block trên nhiều máy, có metadata theo dõi vị trí block, và dùng cache để tránh đọc lại dữ liệu thường xuyên qua mạng. Replication hoặc **erasure coding** (mã hóa dữ liệu có dư để khôi phục khi mất một phần) có thể giúp khôi phục block khi một số node lỗi, tùy thiết kế. Đổi lại, metadata service, mạng và cache trở thành một phần của đường truy cập. Một API trông giống filesystem không đảm bảo các semantics như atomic rename, lock hay ghi từng phần giống hệt filesystem cục bộ.

Block của distributed filesystem thường lớn hơn block thiết bị cục bộ. Đơn vị lớn giúp giảm số metadata cần theo dõi và làm chi phí định vị nhỏ hơn so với lượng dữ liệu đọc, nhất là khi quét file lớn. Đổi lại, một lần đọc nhỏ có thể lấy dư dữ liệu; block lớn không phù hợp cho mọi kiểu truy vấn ngẫu nhiên. Block filesystem, database page và row group của định dạng columnar là ba lớp khác nhau, dù engine có thể gom chúng để giảm I/O mạng.

Đường đi của file cục bộ cũng có nhiều lớp: thiết bị block nằm dưới filesystem; filesystem ánh xạ file và metadata ra block; hệ điều hành có page cache; database có thể có buffer cache riêng. Một lần đọc có thể được trả từ cache ở một lớp mà chưa cần chạm đĩa. Với filesystem phân tán, yêu cầu đọc block thường đi qua mạng tới node đang giữ bản sao, và cache ở node lưu trữ hoặc client có thể giúp lần đọc sau. Khi đo hiệu năng, cần biết đang đo cache hit hay đọc storage thật; khi xét durability, cache trong RAM không thay thế bản ghi bền.

**Object storage** dùng object key thay vì một file handle có thể seek và cập nhật từng byte tùy ý. Các key có dấu `/` thường trông như thư mục, nhưng thường chỉ là quy ước đặt tên. Nhiều object store tối ưu cho object lớn và thao tác theo object; đổi một phần nhỏ có thể yêu cầu tạo lại object. Chúng có thể cung cấp durability cao theo cam kết cụ thể của dịch vụ, nhưng database vẫn cần đảm bảo transaction và metadata của chính nó nhất quán. Vì thế, engine không thể mặc định coi object store là một ổ đĩa ngẫu nhiên có cùng hành vi.

Một database có thể ghi các segment đã sắp xếp, bất biến thành object thay vì file cục bộ. DDIA nêu SlateDB và Delta Lake làm ví dụ cho cách dùng này. Engine vẫn phải tạo segment hoàn chỉnh rồi công bố phiên bản bằng metadata/manifest; tính bất biến của file không làm cho object storage hỗ trợ sửa tùy ý từng byte hay tự cung cấp transaction cho database.

Quy ước key còn ảnh hưởng đến cách liệt kê và đổi tên. `LIST` theo prefix thường trả mọi object có key bắt đầu bằng prefix đó, kể cả các key trong “thư mục con”; object store không cần lưu thư mục rỗng riêng. Một thao tác đổi tên thường phải copy object sang key mới rồi xóa key cũ, nên không tương đương một lần rename nguyên tử của filesystem. Hard link, symbolic link, file lock và ghi từng phần cũng thường không có cùng semantics như file cục bộ. Database lưu nhiều file dữ liệu vì vậy cần publish phiên bản qua metadata/manifest và conditional write theo protocol của mình, không dựa vào việc rename một “thư mục” là commit atomic. API và bảo đảm từng dịch vụ khác nhau; hãy kiểm tra behavior cụ thể trước khi chọn storage backend.

Một row thường nhỏ hơn nhiều so với object mà storage tối ưu để đọc/ghi. Database dùng object storage cho query trực tiếp vì vậy thường gom nhiều row/page vào block lớn, giữ working set ở tầng nhanh, hoặc dùng WAL riêng có latency thấp hơn. Gom nhiều thay đổi thành một lần ghi giúp giảm số API call và chi phí, nhưng phải chờ đủ dữ liệu mới ghi được, làm tăng độ trễ. Object store có thể hỗ trợ conditional write — chỉ ghi nếu version/điều kiện vẫn khớp — như primitive compare-and-set (CAS). Một engine có thể dùng primitive đó để điều phối metadata hoặc bầu leader, nhưng bảo đảm transaction và failover vẫn phụ thuộc protocol database và semantics cụ thể của dịch vụ.

Một số thiết kế còn tận dụng khả năng replication qua nhiều zone hoặc region của object-storage service để tăng độ bền dữ liệu. Khi compute và dữ liệu được đặt cùng vùng, một số đường đọc cũng tránh được phí truyền liên zone; điều này tùy cách nhà cung cấp tính phí và cấu hình thực tế, không phải bảo đảm chung của object storage. Lưu dữ liệu dưới định dạng mở như Parquet, hoặc dùng table format như Iceberg, giúp các engine phân tích/database khác đọc cùng dữ liệu dễ hơn. Khả năng cùng đọc dữ liệu không đồng nghĩa chúng đã dùng chung transaction, snapshot hay giao thức ghi an toàn.

## Tách compute và storage: lợi ích đi cùng một đường mạng mới

Trong database một máy, compute — CPU và RAM chạy query — thường ở cùng máy với storage. Khi tách chúng ra, dịch vụ compute có thể được tăng/giảm riêng; dữ liệu có thể giữ nguyên khi thay compute. Một số thiết kế còn đặt dữ liệu ít đọc ở tầng rẻ/chậm hơn, còn working set ở RAM, SSD hoặc NVMe. Khi compute mới khởi động, cache có thể lạnh và phải nạp lại dữ liệu từ tầng lưu trữ.

Việc tách lớp không xóa trách nhiệm của database. Engine vẫn cần quyết định page/segment nào được ghi, transaction nào đã commit, metadata nào trỏ tới phiên bản dữ liệu nào, và cách khôi phục sau crash. Có thiết kế dùng một WAL hoặc storage độ trễ thấp riêng bên cạnh object storage; có thiết kế gom nhiều thay đổi thành object lớn hơn để giảm số lần gọi. Mỗi cách đổi latency, lượng I/O, chi phí và đường phục hồi. Một object store bền không tự làm một lần `COMMIT` trở nên nguyên tử hoặc bền: database phải có protocol xác định chính xác khi nào được báo thành công.

Một biến thể là kiến trúc **zero-disk**: node compute không giữ dữ liệu bền trên đĩa cục bộ; storage từ xa là nguồn dữ liệu có thẩm quyền, còn RAM/SSD tại node chỉ làm cache. Khi compute bị thay thế, không cần chép trạng thái bền từ đĩa cũ, nhưng node mới phải khôi phục metadata/trạng thái transaction theo protocol và nạp lại cache. Từ “zero-disk” nói về việc node không có local persistent disk; nó không có nghĩa hệ thống không dùng ổ đĩa ở storage service. Mô hình này làm compute dễ thay thế hơn nhưng nhạy với latency, giới hạn và khả năng sẵn sàng của storage service.

Cache cũng cần được gọi đúng tên. Database có thể giữ cùng một trang trong RAM, SSD cục bộ và storage bền. Mất cache thường khiến lần đọc sau chậm hơn vì phải nạp lại dữ liệu; mất bản dữ liệu có thẩm quyền là vấn đề khác. Nếu database xác nhận ghi trong khi dữ liệu mới chỉ ở cache volatile, khả năng sống sót sau mất điện phụ thuộc vào log, flush và cấu hình durability của engine. “Có nhiều bản sao” cũng chưa đủ nếu tất cả bản sao cùng nằm trong một failure domain hoặc chưa nhận bản ghi trước lúc xác nhận.

## Theo một đơn hàng qua ba kiến trúc

Giả sử ứng dụng tạo đơn `O-42`. Để so sánh, ta dùng cùng một giả định: engine ghi thay đổi vào WAL trước, chỉ trả lời thành công sau khi protocol durability đã chọn xác nhận bước ghi đó. Đây là giả định của ví dụ, không phải cam kết mặc định của mọi cấu hình database.

1. **Máy đơn, SSD cục bộ:** engine ghi record vào WAL trên SSD, xác nhận commit rồi mới trả lời. Nếu tiến trình chết nhưng SSD còn, khi khởi động lại engine có thể dùng WAL để phục hồi. Nếu máy và ổ đĩa cùng mất, ví dụ này không có bản khác để khôi phục.
2. **VM và block storage:** engine gửi ghi qua mạng đến block service. Nếu VM hỏng sau khi dịch vụ đã ghi bền nhưng trước khi ứng dụng nhận response, trạng thái đơn có thể đã commit dù client không biết. Có thể khởi động compute thay thế và gắn volume nếu dịch vụ hỗ trợ, nhưng chỉ sau khi ngăn writer cũ tiếp tục ghi. Nếu mạng mất trong lúc I/O, database có thể chờ hoặc báo lỗi; dữ liệu bền không đồng nghĩa dịch vụ đang truy cập được.
3. **Compute tách khỏi storage:** compute gửi WAL/metadata theo protocol của database đến storage service; object có thể được dùng làm tầng bền, còn cache nằm trên compute. Nếu compute chết, node thay thế cần xác định commit nào đã hoàn tất rồi làm ấm cache dần. Nếu mạng tới storage bị ngắt, query và commit cần xử lý trạng thái không truy cập được. Nếu client mất response sau commit, client vẫn cần biết rằng kết quả có thể chưa xác định; retry an toàn là chủ đề riêng.

| Sự cố | Câu hỏi cần trả lời |
| --- | --- |
| Compute/process chết | WAL và dữ liệu đã xác nhận nằm ở đâu? Node khác có thể tiếp quản hay cần phục hồi? |
| Đĩa hoặc storage service lỗi | Có bản sao nào trong failure domain khác? Protocol nào xác nhận bản ghi đã bền? |
| Mạng giữa compute và storage lỗi | Database còn đọc/ghi được không, hay phải dừng để tránh trạng thái không nhất quán? |
| Cache mất | Dữ liệu có thể nạp lại từ nguồn có thẩm quyền không? Cold cache có tạo áp lực lên storage không? |
| Dữ liệu bị xóa hoặc hỏng hợp lệ ở mức logic | Replica có thể sao chép lỗi đó; backup và quy trình restore mới trả lời câu hỏi khôi phục lịch sử. |

Ta không thể trả lời các câu hỏi này chỉ từ tên “cloud”, “SSD”, “multi-zone” hay “managed”. Cần biết failure model, nơi ghi WAL/data, quy tắc xác nhận commit, cách chọn writer khi failover, và khả năng phục hồi đã được kiểm chứng. Bài backup/restore và bài replication sẽ làm rõ từng phần.

## Chọn kiến trúc bắt đầu từ yêu cầu

Một database có thể cần nhiều node vì một máy không còn đủ capacity, vì cần tiếp tục phục vụ khi một node hỏng, hoặc vì muốn đặt dữ liệu hay bản sao phục vụ đọc gần người dùng ở nhiều vùng. Mỗi mục tiêu dẫn đến một kiểu phối hợp khác nhau: partitioning chia tải; replication giữ thêm bản sao; đặt replica gần người đọc có thể giảm round trip nhưng tạo thêm độ trễ đồng bộ và chi phí ghi liên vùng. Hãy gọi tên mục tiêu cần đạt thay vì mặc định “đã lên cloud thì phải phân tán”.

Nếu một node đáp ứng workload, dữ liệu vừa giới hạn, và yêu cầu recovery cho phép, một máy đơn thường có ít đường phối hợp hơn. Thử scale-up hoặc tách workload sau khi đo được nút nghẽn. Khi cần chịu lỗi máy, có thể bổ sung replication hoặc storage độc lập, nhưng cần xác định rõ write acknowledgment và cách failover.

Chọn block storage khi engine cần hành vi block/file mà mình muốn tách vòng đời volume khỏi VM; sau đó đo latency và kiểm tra semantics attach/recovery. Chọn database được thiết kế cho object/disaggregated storage khi lợi ích scale storage và compute độc lập đáng để đổi lấy đường I/O qua mạng, cache và protocol đặc thù. Đừng lấy một object store rồi mount lên làm bằng chứng rằng engine bất kỳ đã trở thành cloud-native.

Với managed service, hỏi rõ ai chịu trách nhiệm cho patch, backup, restore test, nâng cấp, failover, quota và dữ liệu khi rời dịch vụ. Với self-hosting, tính cả thời gian của người vận hành, quy trình thay máy, giám sát dung lượng và diễn tập khôi phục — không chỉ giá máy. Tải ổn định, đội ngũ đã có kinh nghiệm và nhu cầu tùy biến có thể làm self-hosting hợp lý; tải biến động hoặc thiếu kinh nghiệm vận hành có thể khiến dịch vụ quản lý đáng giá. Không lựa chọn nào mặc nhiên rẻ hơn hoặc bền hơn trong mọi workload.

Nhà cung cấp chuyên vận hành cùng dịch vụ cho nhiều khách hàng có thể tích lũy kinh nghiệm và xử lý tốt những tình huống phổ biến. Đổi lại, dịch vụ có thể không cho đội dùng tùy chỉnh sâu như khi tự chạy engine. Đây là một khả năng cần cân nhắc, không phải bảo đảm rằng dịch vụ managed luôn có hiệu năng hay độ sẵn sàng tốt hơn.

## Tự kiểm tra

Một database chạy trên VM dùng SSD cục bộ, có cache RAM lớn và một replica bất đồng bộ ở cùng trung tâm dữ liệu. VM bị thay thế sau khi sự cố; ứng dụng cần biết đơn hàng đã được xác nhận có còn không. Ta đã đủ thông tin để kết luận chưa?

**Giải thích:** Chưa. Ta cần biết “xác nhận” xảy ra sau khi WAL được flush ở node nào, replica đã nhận ghi tới đâu, và liệu cả hai node có thể cùng mất trong một sự cố trung tâm dữ liệu hay không. Cache RAM không phải bản bền. Replica bất đồng bộ có thể chậm hơn leader nên chưa chắc đã có mọi ghi đã xác nhận; vị trí trong cùng trung tâm dữ liệu cũng không bảo vệ trước sự cố ảnh hưởng toàn trung tâm. Cần định nghĩa failure model và tiêu chí durability rồi mới chọn cơ chế/kiểm tra phù hợp.

Khi đọc mô tả kiến trúc database, hãy lần theo một câu hỏi cụ thể: “Sau khi client nhận thành công, bản ghi có thẩm quyền đang ở đâu, và điều kiện nào khiến database cho phép trả lời thành công?” Câu trả lời cho thấy compute, cache, storage, replica và nhà cung cấp đang giữ vai trò gì.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2: chương 1, “Cloud Versus Self-Hosting”, “Cloud Native System Architecture” và “Distributed Versus Single-Node Systems”; chương 2, “Shared-Memory, Shared-Disk, and Shared-Nothing Architectures”; chương 4, segment LSM bất biến và object storage; chương 6, “Databases Backed by Object Storage”; chương 11, “Distributed Filesystems” và “Object Stores”, PDF pp.146, 482–485.
- Số trang PDF đã đọc tương ứng: 36–45, 50, 75, 146, 149, 226–227 (gồm durability đa zone/region, chi phí liên zone và định dạng mở Parquet/Iceberg), và 482–485. Các sơ đồ và tên đơn hàng là ví dụ giải thích do bài tự dựng, không mô tả một sản phẩm cụ thể.

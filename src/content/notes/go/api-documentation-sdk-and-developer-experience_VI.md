---
title: "Tài liệu, SDK và trải nghiệm tích hợp"
category: "Go"
tags: ["golang", "api-design", "documentation", "sdk", "developer-experience"]
description: "Thiết kế đường đi từ lúc một người tìm thấy API đến khi họ gọi được request đầu tiên, hiểu lỗi và tự hoàn thành một luồng tích hợp."
updated: 2026-11-23
translationKey: "go/api-documentation-sdk-and-developer-experience"
---

Một API có thể trả về đúng dữ liệu nhưng vẫn rất khó dùng. Người tích hợp phải đoán lấy token ở đâu, gọi operation nào trước, định dạng request ra sao, lỗi nào có thể sửa và lúc nào được phép thử lại. Khi mỗi câu trả lời nằm ở một trang khác nhau, developer phải tự nối những mảnh đó thành một quy trình.

Hãy hình dung một nhóm bán vé cung cấp API tạo đơn. Một developer mới chỉ cần tạo đơn thử nghiệm đầu tiên, nhưng phải tìm trang bắt đầu, xin quyền, cấu hình môi trường, dựng request, hiểu response rồi tìm cách tra cứu đơn vừa tạo. Chất lượng tích hợp phụ thuộc vào toàn bộ đường đi ấy, không chỉ vào endpoint hay SDK riêng lẻ.

Bài này theo đường đi đó từ đầu đến cuối. Ta sẽ phân biệt các loại tài liệu, code sample, snippet, SDK và framework; xem cách một bộ artifact OpenAPI hỗ trợ thiết kế, triển khai và kiểm tra; rồi viết một client Go nhỏ để hiểu tài liệu cần trả lời điều gì. Mục tiêu là giúp người đọc vừa thiết kế trải nghiệm tích hợp, vừa biết họ cần chuẩn bị gì để tích hợp một API an toàn và có thể vận hành. Bài tiếp nối [capability và use case API](/vi/notes/go/api-capabilities-use-cases-and-resources/), [hợp đồng OpenAPI](/vi/notes/go/api-openapi-design-and-reusable-schemas/) và [guideline cùng lint](/vi/notes/go/api-guidelines-linting-and-design-reviews/).

## 1. Thành công đầu tiên là một mốc đo được

Một trang Getting Started tốt đưa người đọc từ trạng thái chưa biết gì đến một kết quả quan sát được: gọi được request đầu tiên, nhận event đầu tiên hoặc nhận webhook mẫu. Thời gian từ lúc bắt đầu đến kết quả ấy thường được gọi là *Time to Hello World* (TTHW).

TTHW không chỉ đo tốc độ đọc tài liệu. Nó bộc lộ bao nhiêu bước ẩn đang chặn developer: phải xin tài khoản thủ công, chờ cấp quyền, tìm token, cài công cụ, đoán base URL hay tự dựng dữ liệu. Rút ngắn TTHW nghĩa là bỏ những vòng tìm kiếm không cần thiết và chỉ yêu cầu những gì cần cho luồng đầu tiên.

Giả sử request đầu tiên cần một API key, một <code>accountId</code>, một <code>productId</code> và một địa chỉ callback. Nếu hướng dẫn bắt người đọc tự tìm cả bốn giá trị ở các trang khác nhau, bài hướng dẫn chưa thực sự là “bắt đầu nhanh”. Hãy cung cấp sandbox, dữ liệu mẫu và từng bước lấy credential; nếu callback chỉ cần ở một luồng nâng cao, đừng bắt buộc người đọc cấu hình nó ngay.

“Hello World” không nhất thiết là in ra đúng hai từ đó. Với API đồng bộ, nó có thể là một request thành công; với WebSocket, là kết nối và nhận event đầu tiên; với webhook, là nhận được POST mẫu. Chọn một kết quả đầu tiên vừa nhỏ vừa có ý nghĩa với người tích hợp, rồi đo thời gian để đạt được nó. TTHW dài thường chỉ ra bước phải xin quyền, tìm cấu hình hoặc dựng dữ liệu mà đội cung cấp có thể làm rõ hơn.

## 2. Hướng dẫn bắt đầu đi theo happy path

Đường đi đầu tiên nên giả định rằng mọi thứ hoạt động bình thường, nhưng không được bỏ mặc người đọc khi điều đó không xảy ra. Một hướng dẫn dễ theo thường có các phần sau:

1. Nêu điều kiện cần trước khi bắt đầu, chẳng hạn tài khoản sandbox và phiên bản Go tối thiểu.
2. Cho biết lấy base URL và credential ở đâu, đồng thời chỉ rõ credential nào chỉ dùng trong sandbox.
3. Đưa một lệnh hoặc đoạn code có thể chạy được.
4. Cho thấy response dự kiến và giải thích giá trị quan trọng trong response.
5. Trỏ tới đúng trang xử lý lỗi hoặc bước kế tiếp.

Không giả định rằng người đọc đã biết hết thuật ngữ. Nếu cần hiểu bearer token hoặc JSON, giải thích ngắn ngay tại chỗ và liên kết đến phần sâu hơn. Nếu dự án có nhiều luồng tích hợp, một bài bắt đầu chung có thể đưa đến các bài riêng như tạo đơn, xác thực người dùng hoặc nhận webhook.

Kết thúc hướng dẫn bằng một hành động tiếp theo cụ thể: đọc operation reference để xử lý thêm trạng thái, thử luồng thanh toán trong sandbox, hoặc chuyển sang xác thực production. “Tìm hiểu thêm” mà không nói nên mở tài liệu nào sẽ đẩy công việc định hướng trở lại cho người đọc.

Nếu API có nhiều method, kiểu request hay response, ví dụ cần cho thấy những biến thể quan trọng và đầu vào/đầu ra tương ứng. Không cần liệt kê tổ hợp vô hạn; hãy xác định các nhánh mà người dùng thật phải chọn, nói rõ dữ liệu nào thay đổi và kết quả mong đợi là gì. Đừng làm happy path vòng vèo: đưa lỗi hiếm gặp sang trang troubleshooting thay vì bắt mọi người đọc chúng trước request đầu tiên.

## 3. Reference trả lời câu hỏi về một operation

Developer thường vào reference trực tiếp từ tìm kiếm hoặc từ link trong code. Họ có thể chỉ đọc một trang, không đọc chương trước. Vì thế, mỗi operation nên tự cung cấp đủ thông tin để được dùng độc lập:

- mục đích và điều kiện gọi;
- method, path, path/query/header parameters;
- quyền hoặc scope cần có;
- request body, trường bắt buộc và giới hạn dữ liệu;
- response thành công, status code và header có ý nghĩa;
- lỗi có thể gặp, nguyên nhân và bước khắc phục;
- ví dụ request/response và link tới luồng liên quan.

Nếu hai operation cùng có thể trả <code>401</code>, hãy giải thích lỗi ở cả hai reference nếu người đọc cần biết ngay cách xử lý tại operation đó. Reference là tài liệu tra cứu, không phải sách đọc tuần tự; người dùng không nên phải mở thêm mười trang để giải mã một lỗi cơ bản.

Nếu API giới hạn theo user, key hoặc endpoint, reference nên nói rõ giới hạn nào áp dụng cho operation, cách nhận biết đã chạm ngưỡng và bước tiếp theo. Khi quota thay đổi theo tài khoản hoặc thời điểm, đừng chỉ ghi một con số cố định trong docs; hãy liên kết tới API/endpoint tra cứu quota hiện tại nếu dịch vụ có cung cấp, rồi giải thích quy trình xin tăng. Phản hồi 429 và các header rate-limit cần được mô tả theo đúng contract đang triển khai; tên header của nhà cung cấp không tự động trở thành chuẩn HTTP. Bài [rate limit và admission](/vi/notes/system-design/rate-limits-admission-and-backpressure/) đi sâu vào cách chọn policy và thuật toán.

Một operation có thể dài, nhưng nên dễ tìm. Tách trang cho từng operation hoặc chia nhóm hợp lý giúp kết quả tìm kiếm đi thẳng đến tài liệu có thể hành động. Thẻ và tên nhóm cần dùng từ vựng developer sẽ tìm, không chỉ tên nội bộ của nhóm thiết kế.

Hình 9-1 dùng reference Twitch làm ví dụ: nhóm resource, endpoint, mô tả, tham số và response để người đọc tra một method cụ thể. Vì reference thường được mở trực tiếp từ search, nó cần đầy đủ ngay tại trang đó. Có thể lặp phần lỗi thường gặp ở các operation liên quan thay vì bắt developer lần theo nhiều trang; nếu an toàn và khả thi, một API tester nhúng cũng cho phép thử ngay từ tài liệu. Ví dụ và tester vẫn phải phản ánh contract đang chạy.

Expert Advice của Romain Huet (Stripe) xem tài liệu, code sample, thư viện, tính nhất quán của endpoint/parameter/model/error và tốc độ hỗ trợ như các điểm chạm của cùng một trải nghiệm tích hợp. Ông đối chiếu việc thanh toán trực tuyến trước đây phải đọc nhiều trang, mở tài khoản merchant và dựng giải pháp riêng với một API cho phép kết nối nhanh hơn. Đây là góc nhìn và ví dụ của thời điểm sách xuất bản, không phải cam kết về sản phẩm hay SLA hiện nay.

## 4. Tutorial, FAQ và trang đầu có công việc khác nhau

Tutorial dạy một nhiệm vụ xuyên qua nhiều thao tác: xác thực, tạo tài nguyên, kiểm tra trạng thái, rồi xử lý kết quả. Nó giải thích thứ tự và lý do chọn thứ tự đó. Hãy ưu tiên những phần phức tạp hoặc tạo nhiều câu hỏi hỗ trợ; đội support thường biết developer đang mắc ở đâu.

Có thể bắt đầu bằng tutorial cho phần khó như xác thực, security hoặc rate limit, rồi thêm các luồng đơn giản khi có đủ thời gian. Dùng metadata như ngôn ngữ lập trình để developer lọc đúng hướng dẫn. Tutorial phải được cập nhật cùng API; một bài cũ không còn đúng sẽ làm onboarding tệ hơn là thiếu bài.

FAQ trả lời câu hỏi lặp lại theo cách dễ tra cứu. Nên tổng hợp ticket trong buổi trao đổi định kỳ với support, câu hỏi được upvote trên Stack Overflow, điều sales và partner nghe thấy, và câu hỏi developer gửi qua biểu mẫu trên trang. Bỏ thông tin nhận dạng, gom các câu trùng và viết câu trả lời đủ ngữ cảnh để ai cũng áp dụng được. Nếu một câu hỏi xuất hiện liên tục, chỉ thêm vào FAQ có thể chưa đủ: có thể tutorial hoặc API behavior đang gây nhầm.

Trang đầu giúp người đọc xác định API này làm gì, nó có hợp với nhu cầu của họ không và nên bắt đầu ở đâu. Một trang hữu ích nêu ngắn use case, đặt đường dẫn bắt đầu dễ thấy và liên kết đến reference, SDK, sample, changelog, công cụ thử nghiệm cùng hỗ trợ. Trang này phục vụ cả người mới lẫn người quay lại, nên nội dung không nên chỉ là lời quảng bá. Nhà cung cấp có thể cùng nhóm marketing/design thử bố cục và lời kêu gọi hành động; nghiên cứu người dùng qua nhiều vòng giúp cải thiện từng phần của trang. Vì developer thường đến từ search engine, trang phải dễ được tìm thấy và có nội dung nói đúng điều họ đang tìm.

## 5. Tài liệu sống cùng API

Tutorial và code sample có thể trở nên sai sau khi API thay đổi. Nếu request field đã đổi nhưng snippet cũ vẫn hiện trong trang phổ biến nhất, tài liệu lúc đó tạo ra lỗi thay vì ngăn lỗi.

Changelog nên cho biết thay đổi nào đã phát hành, thay đổi nào có thể phá client cũ, thay đổi dịch vụ hoặc bảo mật nào cần biết, và khi nào chúng có hiệu lực. Cho phép theo dõi qua RSS/feed hoặc thông báo nếu người dùng cần biết thay đổi mà không phải tự kiểm tra trang mỗi ngày.

Một trang changelog riêng giúp người quay lại xem điều gì đã thay đổi kể từ lần họ cập nhật tích hợp; email hoặc mạng xã hội phù hợp để thông báo nhưng không thay thế lịch sử có thể tra cứu. GitHub Releases API là ví dụ trong sách cho việc tự động tạo release notes. Ảnh Slack ở Hình 9-5 cho thấy thêm một trang “recent changes” cùng “scheduled changes”; đây là minh họa ở thời điểm xuất bản. Chọn kênh thông báo theo thói quen từng phân khúc developer đã xác định, thay vì giả định một kênh hợp với tất cả.

Điều khoản sử dụng không chỉ là ô cần đánh dấu trước khi tạo tài khoản. Chúng cần nói rõ việc nào được phép và việc nào bị cấm, đồng thời đặt những ranh giới mà client phải thiết kế theo: giới hạn tốc độ, thời gian lưu dữ liệu, cách xử lý hoặc chia sẻ dữ liệu cá nhân, các mục đích sử dụng bị cấm—chẳng hạn nội dung người lớn, cờ bạc hoặc một số hoạt động thương mại nếu điều khoản dịch vụ không cho phép—và quyền cấp phép, bán lại hay dùng API như một phần của API khác. Nếu việc dùng dịch vụ đòi hỏi một điều kiện bổ sung, chẳng hạn xác nhận yêu cầu về quyền riêng tư, điều khoản cần nêu điều kiện đó đủ cụ thể để người tích hợp biết phải làm gì.

Điều khoản có thể cần thay đổi khi API, sản phẩm hoặc hệ sinh thái thay đổi. Khi phát hiện cách dùng sai, nhà cung cấp nên chỉ ra điều khoản liên quan và hướng dẫn người dùng đi đến cách tuân thủ; tài liệu mơ hồ khó giúp cả hai phía giải quyết vấn đề. Hãy viết điều khoản ngắn, trực tiếp và dễ đọc, thay vì biến chúng thành một nghi thức dài mà người dùng chỉ bấm đồng ý. Vì điều khoản có hiệu lực pháp lý, người phụ trách pháp lý phù hợp cần soạn hoặc rà soát; tài liệu kỹ thuật giải thích ranh giới sử dụng nhưng không thay thế tư vấn pháp lý.

Tài liệu cần có người chịu trách nhiệm cập nhật cùng API. Một checklist phát hành có thể yêu cầu rà reference, tutorial, SDK, sample và changelog khi contract thay đổi. Phần nào còn áp dụng cho phiên bản cũ cần ghi rõ phiên bản, thay vì để người đọc tự đoán.

## 6. Sample, snippet và ứng dụng mẫu không thay thế nhau

Một **code sample** cho thấy cách hoàn thành một use case. Sample nhỏ có thể minh họa một request cơ bản; sample application có thể kết hợp nhiều operation thành một luồng nghiệp vụ. Hãy chọn ngôn ngữ mà nhóm developer mục tiêu đang dùng. Một ví dụ ngắn, thống nhất, có chú thích giải thích cách gọi API hữu ích hơn nhiều ví dụ rời rạc nhưng mỗi ví dụ theo một quy ước khác nhau. Sách dùng PHP và Node.js để minh họa các request–response web đơn giản; đó là lựa chọn trong bối cảnh xuất bản của sách, không phải danh sách ngôn ngữ bắt buộc ngày nay.

Một sample có thể chỉ minh họa một khả năng cốt lõi, hoặc ghép nhiều thao tác để cho thấy cách tích hợp. Với ứng dụng mẫu, hãy chọn một bài toán nghiệp vụ thật—sách nêu ví dụ Google I/O và ứng dụng chat Twitch—rồi giữ mã nguồn đủ rõ để người đọc chuyển ý tưởng sang sản phẩm của họ. Nếu ứng dụng bị tối ưu quá chặt cho một kịch bản riêng, nó khó dùng lại. Dù ngắn hay dài, ví dụ nên thể hiện thực hành bảo mật và hiệu năng phù hợp, và cần được cập nhật khi contract API thay đổi.

Một **snippet** là đoạn code ngắn gắn với một trang, một tutorial hoặc một câu hỏi thường gặp. Nó chỉ minh họa phần cần thêm vào chương trình hiện có, thường gói gọn dưới mười dòng, chứ không phải ứng dụng hoàn chỉnh. Chú thích ngắn nên nói đoạn code giải quyết bước nào. Nếu cố ý lược import, khai báo biến hay phần thiết lập để tập trung vào một thao tác, hãy làm rõ ngữ cảnh đó; nếu không, người đọc dễ nhầm một mảnh code với chương trình có thể chạy độc lập.

Cùng một snippet có thể được hiển thị bằng nhiều ngôn ngữ, với bộ chọn ngôn ngữ để người đọc đổi cách thể hiện mà không phải tìm một trang khác. Đây là cách làm hữu ích khi các nhóm developer khác nhau cần xem cùng một bước tích hợp trong ngôn ngữ quen thuộc của họ.

**Ví dụ trong reference** giải thích một request hoặc giá trị cụ thể. Nó cần khớp schema và hành vi đã mô tả. Ví dụ tốt có dữ liệu thực tế vừa đủ để nhìn ra ý nghĩa, nhưng không chứa credential, thông tin cá nhân thật hoặc giá trị bí mật.

Các sample nên thể hiện mặc định an toàn: xác thực đúng cách, xử lý lỗi, không ghi token vào log, và đóng response body trong Go. Một ví dụ ngắn nhưng bỏ mất bước bảo vệ có thể được sao chép nguyên xi vào ứng dụng thật.

## 7. SDK và framework giải quyết hai mức độ khác nhau

SDK (*software development kit*) tạo một lớp mỏng để gọi API bằng ngôn ngữ và nền tảng mà developer đang dùng. Thay vì tự dựng từng HTTP request, người dùng có thể gọi hàm trong thư viện; SDK xử lý các chi tiết lặp lại như tuần tự hóa dữ liệu, gắn thông tin xác thực, đọc response và biểu diễn lỗi. Một giao diện công khai dễ đọc, có tài liệu rõ ràng giúp người dùng hiểu mình đang gọi gì, dù bên trong SDK có thể được tối ưu hoặc che bớt chi tiết triển khai.

Không có một SDK phù hợp cho mọi nhóm. Hãy dựa vào ngôn ngữ, nền tảng và kiểu lập trình thực tế của cộng đồng; đồng thời nghĩ trước cả những tình huống ở rìa ít gặp nhưng có thể ảnh hưởng lớn. Trong phần lời khuyên chuyên gia, Ron Reiter của Oracle nhấn mạnh việc chuẩn bị binding cho nhiều ngôn ngữ, nền tảng và phong cách sử dụng khác nhau. SDK cũng có thể giúp người ít kinh nghiệm hơn tiếp cận API và đóng gói sẵn các cách dùng an toàn. Lời khuyên này giúp cân nhắc phạm vi hỗ trợ; nó không có nghĩa một đội nhỏ phải phát hành SDK cho mọi tổ hợp ngay từ đầu.

SDK cũng có thể được chia thành module để ứng dụng chỉ lấy phần nó dùng. *Designing Web APIs* đưa Facebook Android SDK làm ví dụ về việc tránh buộc mọi ứng dụng phụ thuộc vào toàn bộ bộ SDK khi chúng chỉ cần một nhóm tính năng. Đây là nguyên tắc thiết kế thư viện, không phải lời khuyên tạo thật nhiều package: module chỉ hữu ích nếu ranh giới tính năng rõ, dependency giảm thật và các phần vẫn được kiểm thử, version, hỗ trợ nhất quán.

Framework đi xa hơn SDK: nó định hình luồng ở mức use case và có thể che phần lớn cấu trúc API. SDK có thể cho phép gửi một tin nhắn; framework bot như Botkit của Slack còn tổ chức việc nhận event, giữ trạng thái hội thoại, chờ câu trả lời và gửi phản hồi theo một vòng đời có sẵn. Lớp này hữu ích khi ứng dụng thường xuyên phải phối hợp những bước đó. Với một API đơn giản hoặc developer đã quen kiểm soát từng request, framework có thể là lớp thừa; hãy cân nhắc trình độ người dùng và chi phí phải học, tích hợp, cập nhật nó.

Ví dụ Cloudinary trong sách cho thấy một API REST có thể là con đường chính để khách hàng tải lên, quản lý, biến đổi và phân phối media, bên cạnh giao diện quản trị; công ty hỗ trợ API đó bằng SDK ở nhiều ngôn ngữ. Đây là ví dụ về cách tổ chức được mô tả trong ấn bản của sách, không phải khẳng định về sản phẩm hiện tại.

Không phải API nào cũng cần framework. Nếu API đã ngắn gọn và dễ hiểu, SDK cùng tài liệu mẫu có thể đủ. Mỗi thư viện bổ sung đều cần build, phát hành, hỗ trợ phiên bản, nhận bug, cập nhật theo API và đo mức độ sử dụng. Khi abstraction đủ tốt và được duy trì sát với API, SDK hoặc framework có thể hấp thụ một số thay đổi phía client trong phiên bản mới: ứng dụng chuyển sang phiên bản thư viện mới thay vì tự viết lại mọi chỗ gọi; khả năng mới cũng có thể được đưa vào SDK mới. Điều này hỗ trợ nâng cấp, nhưng không đảm bảo mọi thay đổi đều trong suốt với ứng dụng; vẫn phải kiểm tra tính tương thích. Lưu mã nguồn ở nơi developer dễ khám phá, như GitHub, cũng giúp họ báo lỗi và đóng góp. Hãy chọn ngôn ngữ theo nhu cầu thực tế và tính cả chi phí duy trì trước khi mở rộng danh sách SDK.

SDK có thể bảo vệ quy tắc dùng API tốt hơn nếu cung cấp các default an toàn và lỗi dễ hiểu. Nhưng SDK không thay đổi contract phía server. Nếu server thêm khả năng mới mà SDK chưa cập nhật, người dùng thư viện có thể không gọi được khả năng ấy dù API đã hỗ trợ. Hãy giữ SDK đồng bộ với contract, phát hành thay đổi kịp thời và ghi rõ phần nào có trong phiên bản nào. Sách cũng nêu khả năng tạo SDK từ Swagger cùng metadata của API: sinh mã có thể giảm công việc lặp lại, nhưng đầu ra vẫn cần được rà soát về chất lượng giao diện, tài liệu và độ phù hợp với ngôn ngữ.

Việc đo mức sử dụng SDK nên tách khỏi các call trực tiếp nếu hệ thống đo lường cho phép. Cách này giúp đội ngũ hiểu ngôn ngữ nào đang được dùng và liệu chi phí duy trì từng SDK có tương xứng với giá trị hay không. Số lượt gọi chỉ là một tín hiệu; hãy đọc cùng ticket hỗ trợ và phản hồi của developer.

*Designing Web APIs* còn nhìn SDK như một phần của cách API mở rộng khi có nhiều ứng dụng cùng gọi. Một SDK hữu ích giảm công việc lặp lại cho client, nhưng cũng phải giúp client dùng API đúng nhịp, tránh tạo thêm tải và giữ được giới hạn mà nhà cung cấp đã công bố.

### SDK cần tôn trọng quota

Nếu response có header về quota, SDK có thể đọc chúng để điều chỉnh nhịp gọi. Khi nhận <code>429 Too Many Requests</code>, nó nên đưa ra lỗi có ích và chỉ thử lại sau thời điểm mà <code>Retry-After</code> hoặc contract của nhà cung cấp chỉ dẫn. Đừng biến lỗi thành vòng lặp retry liên tục: mỗi lần thử vẫn là một request mới và có thể làm tình trạng quá tải nặng hơn. API có thể dùng header riêng, vì vậy SDK chỉ nên diễn giải những header được tài liệu hóa.

### Helper phân trang nên có giới hạn

SDK cũng có thể giúp duyệt API phân trang bằng iterator hoặc helper rõ ràng. Nhưng một lệnh “lấy tất cả” có thể âm thầm tạo hàng trăm request. Cần cho caller đặt giới hạn số trang hoặc số kết quả, dừng khi context bị hủy, và giữ lại metadata/cursor để ứng dụng có thể tiếp tục có chủ đích. Xem [phân trang, filter và sort](/vi/notes/go/api-pagination-filtering-sorting-and-limits/) để hiểu contract của page size, cursor và giới hạn kết quả.

### Nén giảm băng thông nhưng tiêu tốn CPU

Nội dung JSON có thể chiếm nhiều byte khi đi qua mạng. Gzip có thể giảm lượng dữ liệu truyền trên mỗi call, đặc biệt khi response lớn và mạng chậm. Đổi lại, client và server cần CPU để nén hoặc giải nén; trên thiết bị di động, CPU còn cạnh tranh với ngân sách pin và nhiệt. Vì vậy, hỗ trợ nén nên được đo với payload và thiết bị thật. SDK không nên tự giả định mọi endpoint hoặc mọi môi trường đều có cùng lợi ích. Các quy tắc representation và content negotiation nằm trong [HTTP operations và representations](/vi/notes/go/api-http-operations-and-representations/).

### Cache phía client giảm request nhưng tạo ranh giới về độ mới

SDK có thể lưu tạm response hoặc dữ liệu được dùng thường xuyên để tránh gọi API lặp lại. Sách lấy thời hạn vài giờ làm một ví dụ khi chính sách cho phép; đây không phải TTL mặc định cho mọi dữ liệu. Thời hạn cần theo độ mới mà nghiệp vụ chấp nhận, hướng dẫn cache trong HTTP và điều kiện thu hồi dữ liệu. Cache phải được tách theo người dùng hoặc tenant khi dữ liệu không được chia sẻ; khi đổi credential, người dùng hoặc quyền, không được trả lại dữ liệu cũ chỉ vì key cache thiếu identity.

Cache trong SDK là state cục bộ của client; HTTP cache có thể thêm intermediary và áp dụng directive khác. Đừng trộn hai cơ chế hoặc khẳng định rằng TTL cục bộ thay cho <code>Cache-Control</code>, validator hay quy tắc bảo mật. Xem [cache và conditional request](/vi/notes/go/api-caching-conditional-requests-and-negotiation/) để theo dõi freshness, revalidation và phạm vi cache.

### Lỗi cần chỉ rõ hành động tiếp theo; retry phải có giới hạn

SDK có thể kiểm tra sớm những điều kiện hiển nhiên như thiếu parameter bắt buộc để tránh gửi request chắc chắn sai. Server vẫn phải xác thực lại vì client có thể cũ, bị sửa hoặc không đáng tin. Khi lỗi xảy ra, SDK nên giữ status, error code và request ID để developer biết nên sửa input, xin quyền, chờ quota hay điều tra phía server. Lỗi authorization không được giải quyết bằng cách gửi lại cùng request.

Exponential backoff tăng dần khoảng chờ giữa các lần thử, nhờ đó nhiều client không liên tục đánh vào API khi đang lỗi. SDK nên có giới hạn attempt và tổng thời gian, tôn trọng <code>Retry-After</code>, và chỉ retry khi loại lỗi cùng semantics của operation cho phép. Câu “các lỗi khác có thể tự retry” trong sách cần được hiểu trong bối cảnh cụ thể; nó không phải quyền retry mọi lỗi. Với một <code>POST</code> đã timeout, client có thể không biết server đã commit chưa. Hãy dựa vào contract idempotency thay vì suy ra an toàn từ việc chưa nhận response; xem [timeout và retry](/vi/notes/system-design/timeouts-retries-jitter-and-hedging/) và [error response](/vi/notes/go/api-errors-and-problem-details/).

### Độ tin cậy của SDK phụ thuộc vào cách phát hành và môi trường chạy

SDK được nhiều ứng dụng nhúng vào nên một lỗi nhỏ có thể buộc nhiều đội nâng cấp. Hãy kiểm thử bảo mật, độ ổn định và khả năng tương thích trước khi phát hành; ghi rõ version API/SDK và thay đổi ảnh hưởng người dùng. Với SDK di động, theo dõi kích thước gói, memory, CPU, số lần gọi mạng và pin thay vì chỉ đo tốc độ trên máy phát triển.

Nếu OAuth hoặc một luồng xác thực phức tạp làm người mới khó tích hợp, SDK có thể đóng gói bước lặp lại nhưng vẫn phải cho ứng dụng kiểm soát scope, consent và nơi lưu credential. Giới hạn số request đồng thời để client không vô tình tạo burst lớn. Cho phép bật logging hữu ích để điều tra, nhưng không ghi token, secret hay dữ liệu nhạy cảm. Cuối cùng, phát hành theo cách quen thuộc với ngôn ngữ: các ví dụ npm, CocoaPods, RubyGems và pip trong ấn bản phản ánh các hệ sinh thái ở thời điểm sách viết; một SDK Go hiện nay thường được phân phối dưới dạng Go module.

### Muốn scale, hãy kiểm tra xem client có cần gọi nhiều như vậy không

Thêm server không phải cách duy nhất để phục vụ thêm người dùng. Hãy hỏi liệu một use case có thể hoàn thành với ít call hơn, API có thể trả dữ liệu phù hợp hơn hay client có thể dùng cursor/cache hiệu quả hơn không. Hành vi SDK và phản hồi của developer giúp phát hiện endpoint khó ghép nối, ví dụ khó hiểu hoặc thao tác đang buộc client polling quá thường xuyên. Dùng phản hồi đó để sửa contract và hướng dẫn; số request thấp hơn có thể cải thiện cả trải nghiệm client lẫn tải lên service.

## 8. Debugger, sandbox và API tester giúp người dùng tự tìm lỗi

Thông báo lỗi rõ ràng là cần, nhưng đôi khi chưa đủ để biết request thất bại ở đâu. Một trang tra request log theo request ID, công cụ xem response đã gửi, hay hướng dẫn debug từng bước có thể giúp developer tự giải quyết lỗi mà không cần gửi ticket.

Sandbox là môi trường cô lập với dữ liệu thử nghiệm, để người dùng tạo, sửa hoặc xóa dữ liệu mà không làm thay đổi dữ liệu thật. Hướng dẫn phải nói rõ sandbox khác production ở điều gì: dữ liệu, credential, callback, giới hạn hoặc khả năng xử lý. Nếu một API tester có thể gọi dữ liệu thật, giao diện cần cho người dùng hiểu họ đang tác động lên môi trường nào trước khi gửi request.

API tester phù hợp khi developer muốn kiểm tra một operation mà chưa cần viết code. Người dùng nhập parameter, gửi request và xem response. Nó giúp khám phá contract và phát hiện lỗi cấu hình, nhưng không thay thế integration test của ứng dụng: test thủ công một request không chứng minh toàn bộ luồng hoạt động trong code production.

Một công cụ debug không nhất thiết phải là debugger tinh vi. Có thể bắt đầu bằng trang web cho phép tra log theo request ID; debugger tích hợp môi trường phát triển có thể lần từng bước khi vấn đề phức tạp hơn. Sách nhận xét rằng ở nhiều trường hợp, cách tra log đơn giản đã đủ để tìm nguyên nhân.

Sandbox nên cho phép thử một đối tượng giả lập có thể sửa hoặc xóa—sách lấy ví dụ một danh sách ảnh—mà không chạm vào dữ liệu sản phẩm. Ngược lại, API tester thường chỉ cần parameter hợp lệ để gọi operation; có tester còn dùng dữ liệu thật. Hình 9-8 minh họa Google APIs Explorer, nơi người dùng điền parameter rồi gửi request mà không cần viết code. Đây là ví dụ trong ấn bản của sách; khi triển khai tester, phải nói rõ môi trường và tác động của request.

## 9. Cộng đồng mở rộng tài liệu, nhưng không thay thế phần nền tảng

Cộng đồng có thể đóng góp tutorial, video, sample, bài giải đáp và SDK. Những tài nguyên này đem lại ví dụ gần với cách developer thật dùng API. Đội ngũ cung cấp API cũng có thể tổ chức video ngắn, webinar, buổi đào tạo trực tuyến hoặc office hours để trình diễn một luồng khó và trả lời câu hỏi của nhiều người cùng lúc. Những hình thức này tốn công chuẩn bị và không thay thế reference có thể tìm kiếm; hãy chọn chúng khi việc xem thao tác hoặc hỏi đáp trực tiếp giúp học tốt hơn. Một buổi trực tiếp có thể được ghi lại để nhiều developer xem sau.

Tuy vậy, lúc cộng đồng còn nhỏ, nhà cung cấp vẫn phải viết bộ hướng dẫn cốt lõi: Getting Started, reference, xác thực, lỗi, chính sách và cách lấy hỗ trợ.

Đánh dấu ai viết tài liệu cộng đồng, phiên bản API mà nội dung áp dụng và lần gần nhất kiểm tra. Khi contract thay đổi, người duy trì cần sửa bài hoặc ghi rõ rằng nó dành cho phiên bản cũ. Nếu không, nhiều kết quả tìm kiếm có thể cùng xuất hiện nhưng đưa ra chỉ dẫn mâu thuẫn.

Video là lựa chọn cho người muốn xem thay vì chỉ đọc, nhưng chi phí sản xuất cũng cần tính đến. Video có thể giới thiệu công nghệ mới, trình bày thực hành chung hoặc đi sâu một chủ đề. Một buổi trình bày trực tiếp có thể được ghi lại để tiếp cận người xem sau đó; video chất lượng cao vẫn cần thiết bị, luyện tập và kỹ năng trình bày. Pro Tip trong sách khuyên làm video ngắn vì lượng người xem có xu hướng giảm mạnh sau hai phút. Amir Shevat kể rằng sau một chuyến đi qua hơn mười hai quốc gia với cùng nội dung trình bày, nhóm Google nhận thấy bản ghi có nhiều lượt xem hơn tổng số người dự trực tiếp rồi đầu tư một nhóm sản xuất video. Đây là câu chuyện trong sách về khả năng mở rộng nội dung đã ghi.

**Office hours** dành một khoảng thời gian định kỳ để developer đặt câu hỏi. Sách kể nhóm Slack Developer Platform lúc mới ra mắt còn quá nhỏ để gặp từng người nên tổ chức hỏi đáp trực tuyến hằng tuần; developer và partner tham gia, đồng thời học được từ câu hỏi của người khác. **Webinar** tạo buổi học trực tuyến có phần trình bày, có thể chia sẻ màn hình hoặc video, và hỏi đáp trong hoặc sau buổi học. Ví dụ chuyên gia của Amir Shevat mô tả buổi đào tạo web hai giờ hằng tháng, kết hợp bài tập thực hành cho khoảng 50 người. Đây là kinh nghiệm được kể trong sách, không phải quy mô cần bắt buộc sao chép.

Sách kết thúc bằng một giới hạn quan trọng: tài nguyên do cộng đồng làm có thể trở thành tutorial, video, sample, câu trả lời, SDK và khóa học, nhưng nhà cung cấp vẫn phải giữ phần hướng dẫn nền tảng. Các ví dụ trong ấn bản gồm Google Developer Experts tạo nội dung; Slack mở SDK và nhận bug fix/code patch; khóa Android Academy tình nguyện ở Tel Aviv; và diễn đàn Twitch dùng để hỗ trợ lẫn nhau, đồng thời gửi phản hồi cho đội developer experience. Ghi công người viết, cho biết phiên bản API mà nội dung áp dụng và phối hợp cập nhật khi contract đổi. Một mục cộng đồng trên developer site giúp chia sẻ nội dung khi đã có đủ tài nguyên, nhưng càng nhiều đóng góp thì việc duy trì tính chính xác càng trở thành công việc thường xuyên. Kết luận của chương là giữ liên hệ với developer và lắng nghe nhu cầu của họ để xây dựng một hệ sinh thái có thể tự duy trì.

## 10. API design reference kit là bộ nguồn cho nhiều giai đoạn

API design reference kit là tập artifact mô tả đầy đủ contract và hỗ trợ người thiết kế, người triển khai, người kiểm thử, người vận hành và người tiêu thụ API. Nó không chỉ là một file OpenAPI. Bộ này cần nối được nhu cầu, user, use case, operation, flow, concept, biểu diễn HTTP, security và những điều đã biết về implementation. Một bộ cơ bản có thể gồm:

| Artifact | Câu hỏi nó giúp trả lời |
| --- | --- |
| Nhu cầu, người dùng, use case và capability canvas | Ai cần làm gì, trong điều kiện nào? |
| OpenAPI và các schema | Operation nào tồn tại, gửi/nhận dữ liệu gì, có behavior và security nào? |
| Guideline, thư viện thành phần và linter | Các API trong tổ chức tuân theo quy ước nào? |
| Implementation notes | Dữ liệu hoặc giới hạn cụ thể liên quan đến hệ thống hiện có ra sao? |
| Mock, prototype hoặc functional checks | Thiết kế có thể được thử, và một số hành vi mong đợi có thể được kiểm tra không? |

Bộ tài liệu này bắt đầu từ lúc xác định nhu cầu và có thể được cập nhật qua design, development, test và deploy. Khi cung cấp API công khai hoặc cho đối tác, nó là đầu vào cho portal thân thiện hơn; người viết tài liệu có thể cần chuyển nó thành hướng dẫn, reference và playground hoàn chỉnh. Với API nội bộ, reference kit có thể chính là tài liệu developer phải dùng mỗi ngày.

Không phải dự án nào cũng cần mọi artifact. Hãy đầu tư theo nhu cầu: nếu cách tính giá phức tạp, thêm ví dụ hoặc test; nếu luồng đơn giản và team gắn kết, không cần viết một bộ giả lập phức tạp chỉ để đủ danh sách. OpenAPI và schema có thể hỗ trợ một phần cho implementation, testing hoặc gateway. Tuy nhiên, nếu gateway từ chối request trước khi application chạy, người gọi có thể nhận lỗi ít chi tiết hơn lỗi nghiệp vụ mà application vốn có thể trả. Hãy quyết định có kiểm tra ở gateway hay không và giữ thông tin lỗi nhất quán qua các lớp.


### Bộ tài liệu đi cùng API qua từng giai đoạn

Figure 19.2 đặt các artifact cạnh nhau để thấy mỗi loại bổ sung một phần hiểu biết: nhu cầu ban đầu; API Capabilities Canvas về người dùng, use case, operation và flow; OpenAPI về resource, operation, dữ liệu vào/ra, hành vi thành công/lỗi và security; tài liệu khác về bối cảnh triển khai; guideline, thư viện OpenAPI và linter về cách API trong tổ chức nên trông và hoạt động; cuối cùng là mock/prototype và functional test nếu bối cảnh cần. Gom chúng thành reference kit giúp người đọc lần từ mục tiêu sang contract, rồi đến phần triển khai cần thiết.

Trong lúc thiết kế, các artifact là mặt phẳng chung để stakeholder kiểm tra API có giải quyết đúng nhu cầu, dễ dùng, tương thích, có thể tiến hóa và đạt yêu cầu hiệu năng hay không. Mock với dữ liệu tĩnh giúp thử cách hiểu giao diện sớm; prototype có hành vi thực hơn có thể làm lộ điều còn thiếu và để consumer thử trước khi code hoàn chỉnh. Đây là vòng lặp thiết kế: kết quả thử có thể khiến team sửa Canvas, OpenAPI hoặc guideline.

Khi phát triển, Canvas và OpenAPI cho implementer bức tranh về operation, dữ liệu, behavior và security; implementation note ghi những ràng buộc đã biết ở hệ thống phía sau. OpenAPI có thể đầu vào cho code generation hoặc validation, nhưng sinh code không tự giải quyết hết logic và validation schema cơ bản không thay phần xử lý lỗi đầy đủ, thân thiện mà application phải cung cấp.

Trong test, tính máy đọc được giúp tạo một phần kiểm tra tự động, nhưng không bao phủ mọi trường hợp. Functional test do người hiểu rõ kỳ vọng thiết kế chuẩn bị có thể phản hồi nhanh cho developer; đội triển khai vẫn phải bổ sung test chi tiết để kiểm tra toàn bộ behavior thực tế. Khi deploy, thông tin schema và security có thể giúp gateway kiểm tra request hoặc cấp quyền cho operation. Nếu gateway từ chối trước application, nó có thể chỉ trả lỗi validation chung thay vì lỗi nghiệp vụ hữu ích hơn; quyết định đặt validation ở đâu phải tính cả trải nghiệm lỗi.

Khi API được cung cấp và tiêu thụ, cùng bộ kit được trình bày theo đối tượng. API public/partner thường cần portal dễ dùng: reference theo operation, guide mô tả hành vi và mục tiêu, cùng playground hoặc demo nếu có. Người viết tài liệu chuyển thông tin nền thành nội dung hướng ra ngoài. Với API private, bộ kit thô có thể là tài liệu duy nhất mà developer nội bộ có; một portal sinh từ OpenAPI, liên kết đến Canvas/guideline và mock tĩnh vẫn có giá trị dù không bóng bẩy như portal public. Hãy chọn mức hoàn thiện theo người dùng và nguồn lực, rồi giữ các artifact nhất quán khi contract đổi.
## 11. Biến OpenAPI thành bản đồ, không bắt nó thay mọi tài liệu

OpenAPI có thể chứa tên, tóm tắt, mô tả, server, operation, schema, response, security và các liên kết tài liệu. Phần mô tả tổng quan có thể trỏ tới nhu cầu ban đầu, capability canvas và guideline. Khi không muốn dồn mọi link vào một field, <code>externalDocs</code> có thể dẫn tới trang trung tâm chứa các tài liệu liên quan. Nếu API chủ yếu trao đổi message bất đồng bộ, AsyncAPI có thể phù hợp hơn cho phần mô tả ấy; nếu cần mô tả một workflow qua nhiều operation hoặc nhiều API, Arazzo có thể khai báo các bước; hãy kiểm tra toolchain có hỗ trợ. Postman Collection là một lựa chọn thực tế để mang theo request, response và chuỗi call cho người tiêu thụ.

Một danh sách operation phẳng khiến người đọc phải tự đoán API đang phục vụ domain và use case nào. Tags có thể nhóm operation theo khái niệm hoặc use case; danh sách tags ở mức gốc có thể xác định thứ tự nhóm trên các tool hỗ trợ nó. <code>operationId</code> có tên rõ và duy nhất hỗ trợ reference, code generation và liên kết giữa artifacts.

Tags mô tả cách nhóm để xem tài liệu, không nhất thiết mô tả trình tự chạy. Nếu một luồng cần thứ tự—ví dụ lấy nguồn thanh toán, lấy người nhận, rồi tạo giao dịch—hãy mô tả thứ tự trong tutorial, capability canvas hoặc artifact phù hợp với luồng. Chỉ nhìn nhóm operation không đủ để suy ra dependency, điều kiện chuyển trạng thái hoặc retry behavior.

Chẳng hạn, trang API Explorer có thể đặt <code>GET /authors</code> trong nhóm Author và <code>GET /authors/{authorId}/books</code> trong nhóm Book, rồi khai báo thứ tự Book trước Author ở danh sách tags gốc. Tags mô tả loại dữ liệu người đọc sẽ tìm thấy; chúng không biến một trang reference thành tutorial.


### Tạo trang tổng quan bằng mô tả và liên kết có chủ đích

Một trang OpenAPI tốt nên giúp người đọc định hướng trước khi họ phải lần từng operation. Trong ví dụ của sách, <code>info.summary</code> nêu API làm gì trong một câu; <code>info.description</code> cho phần giải thích dài hơn và hỗ trợ Markdown, nên có thể chứa mục “Tài liệu liên quan”. Nếu OpenAPI không phải trang trung tâm của mọi artifact, <code>externalDocs</code> ở root có thể trỏ tới trang tổng hợp. Có thể đặt link gần khái niệm hơn ở operation hoặc tag khi nó chỉ liên quan đến một phần cụ thể. Các trường này giúp nối tài liệu; chúng không tự tạo nội dung còn thiếu.

Figure 19.3 dùng OpenAPI 3.1.0. Tài liệu chính thức của phiên bản đó cũng định nghĩa <code>info.summary</code>, Markdown cho <code>description</code>, <code>externalDocs</code> ở root và ở Tag Object. Vì vậy, các trường trong hình không phải tính năng chỉ có ở phiên bản mới. Khi sửa một file thật, vẫn kiểm tra đúng OpenAPI version và khả năng của renderer mà dự án dùng.

Ví dụ tối giản có thể đặt mục tiêu của API ngay đầu file, rồi chỉ tới Canvas và guideline. URL dưới đây là minh họa, cần thay bằng địa chỉ tài liệu thật:

~~~yaml
openapi: 3.1.0
info:
  title: Transfer API
  version: "1.0"
  summary: Manage transfers between accounts.
  description: |
    Create and track account transfers.

    ## Related design material
    - [API Capabilities Canvas](https://docs.example.com/canvas)
    - [API guidelines](https://docs.example.com/guidelines)
externalDocs:
  description: Full API design reference kit
  url: https://docs.example.com/transfer-api
paths:
  /transfers:
    get:
      summary: List transfers
      tags: [Concept - transfer]
      responses:
        '200':
          description: Transfers returned
~~~

OpenAPI nên là một điểm vào có ích, nhưng không cần nhồi toàn bộ tài liệu vào một mô tả dài. Tóm tắt để nhận diện nhanh, description giải thích bối cảnh, còn external link đưa người đọc đến tài liệu phù hợp. Khi mỗi operation hoặc tag có tài liệu riêng, link đặt ở đúng cấp sẽ giúp người đọc khỏi phải tìm trong một danh sách link chung.

### Tags nhóm theo ý nghĩa; tài liệu use case giữ trình tự

Một danh sách operation dài theo thứ tự khai báo không cho thấy ngay các operation nào phục vụ cùng một khái niệm. Gắn nhiều tag cho một operation có thể phản ánh hai góc nhìn: operation thuộc resource nào và nó góp phần vào use case nào. Khai báo các tag ở root giúp mô tả tên/ý nghĩa; thứ tự của danh sách tag gốc có thể được renderer dùng để sắp xếp nhóm. Tuy vậy, OpenAPI chỉ nói thứ tự đó có thể được công cụ sử dụng: không nên giả định mọi renderer thể hiện giống nhau. Tag chưa khai báo cũng có thể được công cụ tự sắp xếp.

~~~yaml
tags:
  - name: Concept - transfer
    description: Operations that create and inspect transfers.
  - name: Use case - transfer money
    description: Find a source, choose a destination, then create a transfer.
paths:
  /transfers:
    get:
      summary: List transfers
      tags: [Concept - transfer]
      responses:
        '200':
          description: Transfers returned
    post:
      summary: Create a transfer
      tags: [Concept - transfer, Use case - transfer money]
      responses:
        '201':
          description: Transfer created
~~~

Danh sách root có thể sắp thứ tự nhóm “Concept” và “Use case”, nhưng nó không thể đổi thứ tự operation bên trong một nhóm thành các bước nghiệp vụ. Tag là metadata điều hướng, không phải dependency, transition hay lời gọi thực thi. Nếu người đọc cần biết phải gọi “liệt kê nguồn”, “chọn đích” rồi mới “tạo chuyển khoản”, hãy mô tả chuỗi đó ở nơi giữ được trình tự.

Có vài mức biểu diễn. Link từ tag đến đúng dòng trong Canvas bằng <code>externalDocs</code> giữ Canvas làm nguồn chính. Markdown trong description có thể ghi danh sách được đánh số, nhúng ảnh sequence diagram hoặc trình bày bảng; cách này dễ bắt đầu nhưng nhóm phải duy trì bản tóm tắt và tránh để nó lệch Canvas/OpenAPI. Nếu muốn dùng ví dụ request/response và chuỗi gọi có thể chạy khi API sẵn sàng, Postman Collection phù hợp hơn. Nếu workflow cần cấu trúc máy đọc được, hãy xem Arazzo và xác nhận toolchain hỗ trợ. Đừng bắt tags gánh một flow mà chúng không thể biểu đạt.
## 12. Schema chi tiết giúp công cụ tạo ra thông tin có ích hơn

Trước hết, hãy xác định dữ liệu cần mô hình hóa và giải thích ý nghĩa của nó; có thể thêm ràng buộc chi tiết ở lượt sau, nhất là khi team chưa quen JSON Schema. Một câu mô tả “số lượng phải lớn hơn 0” người đọc có thể hiểu, nhưng nhiều công cụ không thể kiểm tra từ prose. JSON Schema 2020-12 biểu diễn ràng buộc có thể kiểm tra bằng <code>minimum</code>, <code>maximum</code>, <code>exclusiveMinimum</code>, <code>exclusiveMaximum</code>, <code>minItems</code>, <code>maxItems</code>, <code>minLength</code>, <code>maxLength</code>, <code>pattern</code> và <code>enum</code>. <code>default</code> là annotation khác loại: nó mô tả giá trị mặc định nhưng không phải quy tắc validation và validator không tự điền field bị thiếu. Chẳng hạn, page size tối đa 100 có thể giới hạn collection; trường <code>currency</code> có thể có tập giá trị đã chốt. Giá trị trong <code>enum</code> có thể là bất kỳ giá trị JSON nào, không chỉ chuỗi; chỉ dùng khi tập giá trị của contract thực sự ổn định.

Bài tập ở chương 19 ghép các từ khóa ấy vào schema tốc độ. YAML dưới đây dùng dạng <code>exclusiveMinimum</code> số của JSON Schema 2020-12; schema theo dialect cũ có thể khai báo biên loại trừ theo cách khác:

~~~yaml
components:
  schemas:
    Speed:
      type: object
      properties:
        id:
          type: string
          pattern: "^sp-[a-z]{3}-[0-9]+$"
          examples: ["sp-abc-12345"]
        date:
          type: string
          format: date-time
        value:
          type: number
          exclusiveMinimum: 0
          default: 0
        unit:
          type: string
          enum: [kph, mph]
          default: kph
        direction:
          type: integer
          minimum: 0
          exclusiveMaximum: 360
          description: |
            ##### Implementation details
            Lấy hướng từ cột SPD23 của bảng ZSPD.
    Speeds:
      type: array
      minItems: 1
      maxItems: 100
      items:
        $ref: "#/components/schemas/Speed"
~~~

Đây là phần <code>components.schemas</code> của một tài liệu OpenAPI; <code>Speeds</code> tham chiếu đúng schema <code>Speed</code>. Pattern bám sát bài tập: tiền tố <code>sp-</code>, ba chữ cái thường, dấu gạch nối thứ hai rồi ít nhất một chữ số. Thuộc tính <code>date</code> dùng định dạng ngày-giờ. Ghi chú có heading Markdown cấp năm về cột <code>SPD23</code> chỉ dành cho người triển khai; nếu tài liệu này được đưa cho đối tác hoặc công khai, hãy bỏ thông tin nội bộ khỏi bản xuất bản.

<code>minimum</code>/<code>maximum</code> tính cả biên, còn <code>exclusiveMinimum</code>/<code>exclusiveMaximum</code> loại biên đó. Vì vậy <code>exclusiveMinimum: 0</code> yêu cầu giá trị lớn hơn 0; hướng trong ví dụ hợp lệ từ 0 đến dưới 360. <code>minItems</code>/<code>maxItems</code> giới hạn số phần tử của mảng, còn <code>minLength</code>/<code>maxLength</code> giới hạn độ dài chuỗi. <code>pattern</code> kiểm tra chuỗi có khớp biểu thức chính quy; JSON Schema không tự thêm điểm bắt đầu và kết thúc, nên nếu muốn cả chuỗi phải đúng dạng ID, mẫu thường cần <code>^</code> và <code>$</code>. Nếu ID hiện tại đã theo một chuẩn bên ngoài, đừng thêm prefix riêng làm đổi định dạng chỉ để pattern trông dễ nhận diện hơn; contract phải giữ khả năng tương tác với hệ thống đang dùng chuẩn đó. Khi đưa implementation note như nguồn trường <code>direction</code> vào schema, hãy đánh dấu nó cho người triển khai chứ đừng để lẫn với contract public.

Trong ví dụ này, <code>default: kph</code> ghi lại giá trị mà server dự kiến dùng khi request bỏ trống <code>unit</code>; schema không tự điền giá trị đó. Nếu API cần hành vi mặc định ấy, implementation phải thực hiện và tài liệu phải nói rõ để client dự đoán được.

Ví dụ trong lời giải sách đặt <code>default: 0</code> trong khi <code>exclusiveMinimum: 0</code>, nên giá trị mặc định không thỏa ràng buộc của <code>value</code>. Đây là điểm cần phát hiện khi biến bài tập thành contract thật. Theo JSON Schema, <code>default</code> là annotation: validator không tự chèn giá trị khi thiếu; hướng dẫn chính thức cũng nói giá trị này nên hợp lệ với schema dù quy tắc đó không được validator bắt buộc. Nếu API thật sự áp dụng giá trị mặc định 0 thì nó mâu thuẫn với quy tắc “lớn hơn 0”. Hãy làm rõ ý định: cho phép 0, chọn default dương, hoặc bỏ default và để server/client yêu cầu giá trị.

Giới hạn nào phụ thuộc tài khoản, cấu hình hoặc thời điểm thì schema tĩnh không thể tự tính ra. Ví dụ, hạn mức giao dịch có thể khác theo tài khoản và thời điểm; một enum hay con số cố định sẽ mô tả sai một số người gọi. Nếu mỗi merchant có danh sách tiền tệ khác nhau, contract cần giải thích cách lấy danh sách hợp lệ hoặc cung cấp operation để đọc nó. Schema nên mô tả điều máy kiểm tra được; prose vẫn cần giải thích ý nghĩa nghiệp vụ, cách tra giá trị động và trường hợp phụ thuộc ngữ cảnh.

### Khi một trường làm thay đổi quy tắc của trường khác

Một số ràng buộc phụ thuộc vào quan hệ giữa nhiều điều kiện. <code>allOf</code> yêu cầu dữ liệu thỏa tất cả schema con; <code>anyOf</code> yêu cầu thỏa ít nhất một; <code>oneOf</code> yêu cầu thỏa đúng một; còn <code>not</code> loại dữ liệu thỏa schema được nêu. Dùng <code>oneOf</code> khi “chỉ đúng một lựa chọn hợp lệ” thật sự là quy tắc, vì validator có thể phải kiểm tra nhiều nhánh.

Với <code>if</code>, <code>then</code> và <code>else</code>, schema chọn một bộ ràng buộc theo dữ liệu. Ví dụ, nếu <code>paymentMethod</code> là <code>card</code> thì cần <code>cardToken</code>; nếu không thì cần <code>bankReference</code>. <code>dependentRequired</code> biểu diễn quan hệ “nếu có thuộc tính này thì cũng phải có thuộc tính kia”; chiều ngược lại không tự phát sinh, nên nếu cần cả hai chiều hãy khai báo cả hai. <code>dependentSchemas</code> áp dụng thêm một schema khi một thuộc tính xuất hiện. Schema được áp dụng độc lập, không phải thao tác gộp hay ghi đè schema ban đầu.

Tên và khả năng hỗ trợ các keyword phụ thuộc vào dialect. Từ Draft 2019-09 trở đi, hai dạng dependency được tách thành <code>dependentRequired</code> và <code>dependentSchemas</code>; trước đó chúng nằm trong <code>dependencies</code>. Hãy xác định dialect mà tài liệu OpenAPI hoặc validator dùng, rồi thử đúng validator và code generator của dự án trước khi dựa vào những quy tắc này.

Ràng buộc quá mạnh hoặc sai cũng gây lỗi cho client và code generator. Đặt format, pattern hay min/max chỉ khi đó thật sự là một quy tắc của contract. Nếu một công cụ không hỗ trợ từ khóa schema, hãy xác minh phiên bản và khả năng của công cụ rồi quyết định có cách diễn đạt tương thích nào mà không làm sai ý nghĩa hay không.

## 13. Ví dụ cần khớp với schema và giải thích đúng tình huống

Ví dụ giúp biến kiểu trừu tượng thành dữ liệu có thể hình dung. Tài liệu sinh tự động đôi khi chỉ đưa <code>"string"</code> hoặc <code>"lorem ipsum"</code>; chúng cho biết kiểu dữ liệu nhưng không giúp người đọc hình dung giá trị thật. Hãy thay chúng bằng dữ liệu giả lập có dạng gần thực tế, đồng thời bỏ thông tin cá nhân và bí mật. Trong <code>Schema Object</code>, JSON Schema 2020-12 đặt các mẫu trong mảng <code>examples</code>; OpenAPI 3.1.0 đã đánh dấu <code>example</code> đơn lẻ ở Schema Object là deprecated (không khuyến khích dùng), còn OpenAPI 3.2.1 giữ nó chỉ để tương thích ngược. Với <code>Parameter</code>, <code>Header</code> và <code>Media Type</code>, OpenAPI dùng map <code>examples</code> có tên. Mỗi <code>Example Object</code> có thể dùng <code>dataValue</code> cho giá trị theo schema, <code>serializedValue</code> cho dạng đã serialize để gửi trên dây, hoặc <code>externalValue</code> để tham chiếu dữ liệu bên ngoài; <code>value</code> phù hợp khi cần tương thích phiên bản cũ và dữ liệu biểu diễn tự nhiên bằng JSON/YAML.

Hãy dùng ví dụ để trả lời câu hỏi cụ thể. Một <code>label: "string"</code> không cho người đọc biết nhãn trông như thế nào; <code>"Monthly saving"</code> minh họa được dạng dữ liệu. Một response <code>200</code> với <code>data: []</code> cũng có thể dạy rằng “không tìm thấy kết quả” là danh sách rỗng trong thiết kế này, chứ không phải <code>404</code>—miễn là đó thật sự là contract của API.

Ví dụ phải thỏa schema nhưng schema đúng vẫn không đảm bảo ví dụ diễn tả được nghiệp vụ. Một map <code>examples</code> ở request/response có thể có key như <code>NoTransaction</code> và <code>Transactions</code>; key định danh tình huống, còn <code>summary</code> nói rõ người đọc đang xem trường hợp nào. Ví dụ dưới đây cho thấy một response rỗng và một response có giao dịch. Cả hai đều là HTTP 200 theo contract minh họa này; API khác có thể chọn quy ước khác.

~~~yaml
responses:
  '200':
    description: Danh sách giao dịch theo bộ lọc
    content:
      application/json:
        schema:
          type: object
          required: [data]
          properties:
            data:
              type: array
              items:
                type: object
                required: [id, amount]
                properties:
                  id: { type: string }
                  amount: { type: number, minimum: 0 }
        examples:
          NoTransaction:
            summary: Không có giao dịch khớp bộ lọc
            value: { data: [] }
          Transactions:
            summary: Có giao dịch khớp bộ lọc
            value:
              data:
                - id: txn-101
                  amount: 250
~~~

Renderer có thể hiện các example như tab hoặc danh sách, nhưng cách trình bày tùy công cụ. Linter/validator xác nhận cấu trúc; reviewer xác nhận rằng ý nghĩa, quyền riêng tư, trạng thái và mối quan hệ giữa các ví dụ hợp lý. Ví dụ do AI đề xuất cũng cần kiểm tra lại như mọi dữ liệu khác. Trong OpenAPI 3.1, ví dụ nằm trong <code>Schema Object</code> là giá trị JSON Schema đặt cạnh schema; map <code>examples</code> ở Parameter/Header/Media Type chứa Example Object và có thể tham chiếu <code>components.examples</code>. Đừng nhầm mảng <code>examples</code> của JSON Schema với map ví dụ OpenAPI có tên. Ở OpenAPI 3.2.1, Example Object còn phân biệt giá trị dữ liệu với giá trị đã serialize; nếu cần chạy trên phiên bản cũ, hãy xác nhận phiên bản và khả năng tương thích của tool mà dự án sử dụng.

## 14. Tái sử dụng và nối ví dụ qua một hành trình

Nếu nhiều operation cần cùng một ví dụ khái niệm, OpenAPI hỗ trợ đặt example có thể tái sử dụng dưới <code>components.examples</code> rồi tham chiếu tới nó. Đây là cách giảm trùng lặp khi một pattern cần xuất hiện ở nhiều operation. Quy tắc lint có thể nhắc team dùng ví dụ chung cho những operation cùng tuân theo pattern. Sách minh họa Spectral với <code>oas3-valid-media-example</code> cho ví dụ gắn với Media Type và <code>oas3-valid-schema-example</code> cho ví dụ gắn với Schema Object. Các rule này kiểm tra ví dụ có khớp schema hay không; tên rule và phạm vi thực tế cần được xác nhận theo ruleset/version Spectral mà dự án đang chạy.

Để người đọc nối request với response, dùng cùng key và summary—chẳng hạn <code>Success</code>—trên hai phía. Nhưng request/response rải ở nhiều vị trí trong OpenAPI nên các bộ tương tác đầy đủ có thể khó quản lý. Postman Collection hoặc định dạng tương tự phù hợp hơn khi cần giữ toàn bộ request, response, status và chuỗi call để thử hoặc mô phỏng.

Không cần viết mọi tổ hợp dữ liệu ngay khi thiết kế. Reference kit cần ví dụ đủ để làm rõ quyết định và hỗ trợ người thực hiện; bộ dữ liệu mẫu rộng cho portal hoặc demo có thể được hoàn thiện sau khi đã có implementation thật.

## 15. Implementation notes đúng chỗ, đúng đối tượng

Một số thông tin chỉ liên quan đến implementation, ví dụ trường API lấy từ cột nào trong bảng cũ hoặc cần sắp xếp danh sách theo quy tắc nào của hệ thống. Nếu người triển khai cần chi tiết ấy để code đúng, có thể đặt ghi chú trong trường <code>description</code> gần schema hoặc operation; Markdown cho phép tạo tiểu mục như <code>Implementation notes</code> để người đọc nhận ra đối tượng của ghi chú. Một custom extension như <code>x-implementation-notes</code> cũng là lựa chọn nếu toolchain biết cách xử lý và hiển thị nó.

Quy tắc dùng chung—ví dụ guideline về cursor pagination hoặc quy ước chung của SDK—nên nằm trong guideline hoặc thư viện dùng chung, để các operation không phải sao chép cùng lời giải thích.

Ghi chú nội bộ có thể tiết lộ bảng dữ liệu, tên hệ thống, cách phân quyền hoặc giới hạn kiến trúc. Trước khi dùng cùng file làm tài liệu cho đối tác/công khai, hãy loại bỏ những phần đó hoặc xuất bản một contract sạch. Tài liệu không được biến ghi chú implementation thành cam kết public mà API không có.

## 16. Thiết kế OpenAPI cho code generation mà không làm sai contract

Code generator có thể dùng tags để nhóm hàm hoặc module, và <code>operationId</code> để tạo tên function ổn định. Tùy công cụ, ta còn có thể chọn một số tag để sinh mã hoặc bỏ qua tag chỉ phục vụ tài liệu. Tên được suy ra tự động từ method/path có thể dài hoặc khác nhau giữa các generator; operation ID rõ và duy nhất giúp ổn định hơn. Linter có thể kiểm tra chúng tồn tại và không bị trùng. Tài liệu OpenAPI cũng có thể làm đầu vào để tạo test hoặc ứng dụng tiêu thụ API, nhưng mã sinh ra chỉ là đầu ra cần được kiểm tra trên đúng generator và cấu hình của dự án.

Các generator không hỗ trợ mọi keyword JSON Schema như nhau. Một schema dùng <code>allOf</code> hoặc polymorphism có thể tạo kiểu Go khó sử dụng hoặc làm generator thất bại. Đừng âm thầm đơn giản hóa schema đến mức hợp đồng mất chính xác chỉ vì một tool. Trước hết thử chính generator và version mà dự án sẽ dùng, kiểm tra code tạo ra có diễn tả đúng contract không, rồi cân nhắc schema khác, generator khác hoặc client viết tay.

Bài tập của chương biến tags thành một quyết định có thể kiểm tra: nhóm các operation trả về Book trước, rồi đến Author. Hãy gắn tag theo resource trong dữ liệu trả về, kể cả khi path bắt đầu bằng resource khác. Ví dụ, <code>GET /books/{bookId}/authors</code> thuộc nhóm Author; tag không nhất thiết lặp lại tiền tố của URL.

~~~yaml
tags:
  - name: Book
  - name: Author
paths:
  /authors:
    get:
      tags: [Author]
      operationId: listAuthors
  /authors/{authorId}/books:
    get:
      tags: [Book]
      operationId: listBooksByAuthor
  /books:
    get:
      tags: [Book]
      operationId: listBooks
  /books/{bookId}/authors:
    get:
      tags: [Author]
      operationId: listAuthorsByBook
~~~

Đây là fragment tập trung vào cách nhóm; một OpenAPI document dùng thật còn phải khai báo parameter cho <code>authorId</code>/<code>bookId</code> và response cho từng operation. Danh sách tag ở root đặt Book trước Author cho những công cụ dùng thứ tự đó. Generator có thể dùng tags để nhóm code và dùng <code>operationId</code> đặt tên hàm, nhưng cấu trúc package/class cuối cùng còn tùy generator và cấu hình.

Lời giải Exercise 19.1 trong Appendix 18 xác nhận cách làm: khai báo các tag ở cấp tài liệu theo thứ tự nhóm muốn hiển thị, rồi gắn tag tương ứng vào từng operation. Chỉ thêm mô tả khi nó giúp người đọc phân biệt nhóm; tag giúp điều hướng và phân loại, không tự mô tả thứ tự các bước của một workflow.

Code generation là một cách bắt đầu, không phải bằng chứng rằng SDK đã dễ dùng. API client sinh ra vẫn cần review tên hàm, kiểu dữ liệu, error model, retry behavior, context propagation, credential handling và documentation. Một thư viện ít boilerplate nhưng buộc người dùng đoán cách dùng vẫn là trải nghiệm kém.

## 17. Mock, prototype và test trả lời các câu hỏi khác nhau

**Mock** tạo response mô phỏng để designer và consumer thử xem contract có dễ dùng không. Mock tĩnh có thể lấy dữ liệu từ schema hoặc examples; một số tool có thể dùng template, dữ liệu đầu vào hoặc state được giữ giữa các request để giả lập hành vi phong phú hơn. Nó hữu ích khi cần khám phá request/response hoặc cho app khác bắt đầu phát triển song song.

Một mock sinh response từ OpenAPI thường có ích hơn khi schema và examples cụ thể: tool có thể tạo dữ liệu đúng hình dạng và, nếu hỗ trợ, kiểm tra request đầu vào. Nhưng response lỗi do mock trả về vẫn có thể khác behavior thật của API. Sách nêu Microcks và Postman như những ví dụ công cụ; hãy kiểm tra phiên bản, khả năng và cấu hình thực tế trước khi chọn.

**Prototype** là implementation sớm có logic cần thiết cho tình huống đang thử. Mock có thể dùng template để tạo ID hoặc ngày khác nhau, dùng script để chọn chuyển khoản xử lý ngay hay xử lý sau dựa trên ngày đầu vào, rồi lưu dữ liệu để request tiếp theo đọc lại. Chẳng hạn, mock nhận <code>POST /transfers</code>, lưu chuyển khoản với ID vừa tạo, sau đó trả đúng bản ghi ấy cho <code>GET /transfers/{id}</code>. Nếu phải viết quá nhiều cấu hình và script chỉ để tái tạo một vài luồng, một prototype nhỏ có behavior thật đôi khi cho feedback sớm hơn. Người triển khai có thể bắt đầu bằng skeleton trả dữ liệu tĩnh rồi thêm logic khi thiết kế rõ dần; sau đó prototype tiếp tục thành implementation, và mock hoàn chỉnh có thể được tạo từ implementation thật nếu vẫn cần.

Cả mock lẫn prototype trong giai đoạn thiết kế đều không chứng minh rằng production API đã an toàn, đúng hiệu năng, hoặc bao phủ mọi edge case. Mock có thể chỉ trả ví dụ hợp lệ; prototype có thể chỉ triển khai phần đang thử. Ghi rõ hành vi nào được mô phỏng để người dùng không hiểu nhầm độ tin cậy của môi trường.

Functional check có thể chốt một kỳ vọng dễ bị hiểu khác nhau: ví dụ tạo đơn thành công phải trả ID, hoặc dùng ID vừa nhận để đọc lại đúng đơn. Một Postman Collection có thể giữ request và dùng script sau request để kiểm tra response có đúng kỳ vọng không. Test độc lập implementation hữu ích khi nhóm thiết kế và nhóm code khác nhau hoặc một bên thứ ba triển khai contract; định dạng portable giúp test chạy được dù hai bên dùng ngôn ngữ khác nhau. Nhưng vài contract checks chỉ bao phủ một phần hành vi, không thay thế test đầy đủ cho behavior, dữ liệu, bảo mật, hiệu năng và lỗi của implementation.

Testing trong toàn bộ vòng đời còn có thể kiểm tra tính đúng của dữ liệu, hành vi, hiệu năng và bảo mật; các vai trò như developer, QA và security specialist có thể phụ trách những phần khác nhau vào những thời điểm khác nhau. Bài kiểm tra chức năng ở design chỉ làm sáng tỏ những kỳ vọng đã chọn, không đại diện cho toàn bộ giai đoạn testing.

Nếu một tổ chức có API dùng chung do nhiều team triển khai—chẳng hạn upload file hoặc health check—các test sẵn và reference implementation có thể ngăn mỗi team tạo ra một biến thể không tương thích. Với một standard liên ngành do nhiều tổ chức độc lập thực hiện, bộ conformance test toàn diện cần xác nhận implementation khớp standard; phần test đầy đủ có thể được hoàn thiện ở giai đoạn sau của vòng đời standard. Đây là hai phạm vi khác nhau: test thiết kế sớm giảm lệch giữa các team, còn bộ compliance toàn diện là artifact của standard đã trưởng thành.

## 18. API có ranh giới rõ thì người mới dễ chọn đúng

Một API bao trùm mọi operation trong tổ chức có thể làm developer khó biết nên bắt đầu từ đâu. Sau khi hiểu resources, operations và flows, hãy nhóm các operation có quan hệ, rồi xem có tập độc lập nào phục vụ mục đích rõ hơn không. Ví dụ, quản lý thông tin tài khoản và chuyển tiền có thể là hai tập operation riêng dù chúng cùng dùng IBAN.

Không nên tách API quá sớm: ban đầu ta có thể chưa hiểu hết use case hoặc quan hệ giữa operation. Cũng không nên gộp mọi thứ vì chúng nằm trong cùng một ứng dụng. Một implementation có thể phơi bày nhiều API; các API tách biệt vẫn có thể nối với nhau qua identifier chung.

API name giúp người đọc hiểu boundary. Dùng tên mô tả domain, business concept hoặc capability như <code>Money Transfer</code>; tránh tên chung chung như <code>API</code>, tên dự án tạm thời hoặc tên kiến trúc nội bộ không cho biết người dùng làm gì. Chọn tên sau khi đã làm rõ operation và mục đích, vì boundary có thể thay đổi trong lúc thiết kế. Nếu phù hợp với quy ước định tuyến, tên này có thể xuất hiện trong base path được khai báo ở OpenAPI <code>servers.url</code>, chẳng hạn base <code>/money-transfer</code> cho các path con. Chọn cách này để giúp người dùng và gateway phân biệt API, không phải vì mọi API đều bắt buộc có tên trong URL.

Hãy thử với ba tên cho một API giao vận: <code>Zeus API</code> chỉ nói đây là API của một dự án có tên mã; <code>Logistics API</code> rõ domain hơn nhưng có thể rộng hơn những operation chỉ về giao hàng; <code>ReGenesis Shipment API</code> có phần “Shipment” mô tả capability nhưng “ReGenesis” sẽ nhanh chóng lỗi thời. Nếu các operation chỉ tập trung vào giao hàng, <code>Shipment API</code> diễn tả boundary chính xác hơn. Nếu nhóm operation còn lẫn quản lý kho và tính cước, hãy xem lại ranh giới trước khi chốt tên.

Tương tự, một hệ thống trường học có thể tách operation nghỉ phép nhân viên khỏi quản lý sinh viên và môn học. Course và student có thể thành hai API nhỏ hơn khi có mục đích độc lập; việc cần dùng chung ID course/student cho ghi danh hoặc lập lịch thi không tự động buộc chúng thành một API. Hãy kiểm tra luồng thực tế và xác nhận với người hiểu nghiệp vụ trước khi chia.

Thời điểm chọn độ lớn rất quan trọng: hãy làm rõ resource, operation và flow trước, rồi mới quyết định một hay nhiều API. Nếu chưa chắc, bắt đầu với một ranh giới rộng hơn rồi tách khi đã hiểu cách các nhóm operation được dùng. Cách này tránh chia theo phỏng đoán, nhưng có thể buộc consumer đổi cấu hình, base path hoặc một phần mã gọi khi ta tách sau này. Đó là một đánh đổi có thể quản lý, không phải lời hứa rằng thay đổi ranh giới luôn trong suốt.

Tên nên phản ánh capability, không gắn vào ứng dụng hoặc kênh hiện thời. Chẳng hạn, <code>Online Money Transfer</code> có thể khiến người đọc nghĩ API chỉ hỗ trợ web, dù cùng nghiệp vụ có thể được gọi từ mobile hoặc xử lý theo lô. Tên <code>Money Transfer</code> giữ trọng tâm ở công việc mà các operation thực sự cung cấp. Tương tự, tên quá rộng như <code>Banking API</code> sẽ gây kỳ vọng sai nếu API chỉ cho phép đọc thông tin tài khoản.

Listing 11.1 minh họa hai lớp path: OpenAPI <code>servers.url: /account</code> làm base path, rồi <code>/accounts</code> là path của resource bên dưới. Gateway có thể dùng prefix để định tuyến, còn người đọc dùng nó để phân biệt API. Thường không cần thêm hậu tố <code>API</code> vào base path; quy ước thực tế còn phụ thuộc cách tổ chức version và routing. Base path vì vậy là một lựa chọn triển khai hợp đồng, không tự nó tạo ra một ranh giới nghiệp vụ tốt.

## 19. Có thể khám phá API lúc chạy, nhưng phải có lý do

HTTP và hypermedia có thể giúp consumer biết resource liên hệ với resource nào hoặc hiện cho phép hành động nào. <code>OPTIONS</code> hỏi về các lựa chọn giao tiếp của target; một response thành công có thể gửi <code>Allow</code> để liệt kê các method resource hiện hỗ trợ. Server phải gửi <code>Allow</code> trong response <code>405 Method Not Allowed</code>, và tập method có thể thay đổi theo thời điểm. Header <code>Link</code> có thể đưa link tới trang tiếp theo, định dạng khác hoặc resource liên quan. Các định dạng như HAL, Siren, JSON:API và JSON-LD chuẩn hóa một phần cách biểu diễn link; một số format như Siren còn biểu diễn action.

### Dùng OPTIONS để hỏi target hỗ trợ gì

<code>OPTIONS</code> hỏi server về các lựa chọn giao tiếp của target mà không yêu cầu thực hiện hành động lên resource. Trong ví dụ của sách, client hỏi <code>OPTIONS /transfers/123</code>; server trả <code>200 OK</code> cùng <code>Allow: GET, DELETE</code> khi lệnh chuyển tiền đó chỉ còn đọc hoặc hủy được. Một resource khác hoặc trạng thái khác có thể quảng bá tập method khác. RFC 9110 khuyến nghị response thành công của <code>OPTIONS</code> gửi những header mô tả tính năng áp dụng cho target, chẳng hạn <code>Allow</code>; response cũng có thể có body mô tả lựa chọn đó.

Đọc <code>Allow</code> đúng phạm vi: nó liệt kê method HTTP được quảng bá là hỗ trợ cho resource tại thời điểm request, và server bắt buộc gửi nó trong response <code>405</code>. Nó không phải danh sách đầy đủ quyền của người dùng, điều kiện nghiệp vụ hay mọi chuyển trạng thái có thể xảy ra. Ví dụ, <code>DELETE</code> xuất hiện trong <code>Allow</code> không đảm bảo người gọi hiện tại có quyền xóa; authorization và điều kiện của lệnh vẫn cần được xử lý ở contract. Vì thế, khám phá lúc chạy có thể bổ sung tài liệu nhưng không thay thế nó.

### Dùng Link để mô tả quan hệ, không tạo thêm coupling

Mỗi link trong header <code>Link</code> chỉ ra URI đích và một quan hệ qua tham số <code>rel</code>; loại biểu diễn có thể được gợi ý bằng <code>type</code>. Ví dụ sau trỏ đến trang kế tiếp và bản CSV thay thế:

~~~http
Link: </accounts/123/transactions?page=2>; rel="next"
Link: </accounts/123/transactions.csv>; rel="alternate"; type="text/csv"
~~~

Consumer có thể theo link <code>next</code> thay vì tự dựng quy tắc phân trang, hoặc mở link <code>alternate</code> để lấy dạng khác. Link cũng có thể nối một lệnh chuyển tiền với tài khoản nguồn hoặc người nhận có liên quan. Nhưng <code>type</code> chỉ là gợi ý về media type; client vẫn nên đọc <code>Content-Type</code> của response thực tế. Định danh của tài khoản hoặc người nhận vẫn nên nằm trong dữ liệu nếu nó là sự thật nghiệp vụ mà consumer cần, kể cả khi có link điều hướng tương ứng.

Link do server cung cấp không tự bảo đảm URI an toàn hay phù hợp để client tự động gọi. Client tổng quát cần giới hạn scheme và đích được tin cậy, tránh gửi credential sang origin không mong đợi, và áp dụng chính sách tương tự trước khi theo link. Điều này đặc biệt quan trọng với chương trình server-side tự fetch URL, vì URL không tin cậy có thể tạo đường truy cập vào mạng nội bộ. RFC 8288 cũng lưu ý rằng link metadata không tự có bảo đảm bí mật, toàn vẹn hoặc tin cậy.


Các media type chuẩn khác nhau ở chỗ chúng đặt phần điều khiển ở đâu. HAL giữ các field nghiệp vụ trong JSON và thêm bản đồ <code>_links</code> cho các relation như <code>self</code>, <code>source</code> và <code>destination</code>. Siren giữ dữ liệu trong <code>properties</code>, công bố link trong mảng <code>links</code>, và có thể mô tả thao tác qua mảng <code>actions</code> với tên, method và target. JSON:API, JSON-LD và các định dạng khác có grammar cùng vocabulary riêng; một object JSON tự thêm field <code>links</code> không tự trở thành hợp đồng hypermedia liên thông.

Chọn định dạng chỉ khi cả provider lẫn client có thể dùng nó. Với phần giải thích chi tiết về relation, action, vocabulary và cách client đọc từng media type, xem [bài về vocabulary và affordance hypermedia](/vi/notes/go/api-hypermedia-vocabularies-and-affordances/). Với từng hành trình nhiều resource, xem bài về [workflow hypermedia](/vi/notes/go/api-hypermedia-workflows-and-progress/).



Consumer dùng hypermedia không cần tự nối path từ ID nếu response cung cấp link đã sẵn sàng. Điều này có thể hữu ích khi địa chỉ hoặc khả năng thay đổi, khi client muốn khám phá động, hoặc khi một client tổng quát cần đọc metadata để quyết định bước tiếp theo. Sách cũng nêu client tự động hoặc client AI như những trường hợp có thể hưởng lợi, miễn là chúng hiểu media type và vocabulary mà provider công bố. Provider có thể chọn biểu diễn hypermedia qua content negotiation, để client yêu cầu media type thích hợp trong <code>Accept</code> và vẫn dùng JSON thuần khi không cần metadata điều hướng. Ví dụ, request có thể gửi <code>Accept: application/hal+json</code> hoặc <code>Accept: application/vnd.siren+json</code>; response cần cho biết representation thực tế qua <code>Content-Type</code>. Provider cũng có thể quảng bá dạng thay thế bằng header <code>Link</code> với quan hệ <code>alternate</code> và gợi ý <code>type</code>. Client vẫn phải kiểm tra response thực tế vì metadata này không thay thế việc thương lượng representation.

Nhưng metadata khám phá không nên trở thành nơi duy nhất chứa sự thật nghiệp vụ. Nếu việc một chuyển khoản có thể hủy là thông tin quan trọng, response dữ liệu vẫn nên thể hiện điều đó, chẳng hạn bằng trạng thái hoặc cờ có ý nghĩa. Link đến tài khoản nguồn có thể bổ sung đường điều hướng nhưng không nên làm mất mã tài khoản nguồn nếu consumer cần mã ấy trong dữ liệu.

Hypermedia tăng độ phức tạp cho provider, client và hệ sinh thái thư viện. Nếu developer chỉ cần API ổn định, được mô tả rõ, và các client biết sẵn các thao tác, có thể chưa cần nó. Hãy chọn dựa vào nhu cầu navigation/runtime discovery; có thể thêm format hypermedia qua content negotiation sau, nếu thiết kế cho phép.

Tài liệu API tương tác và hypermedia giải quyết hai câu hỏi khác nhau. Trong ví dụ theo thời điểm xuất bản của Newman, một service có thể cung cấp file mô tả API bên cạnh chương trình; thư viện có thể sinh file đó từ code, rồi Swagger dùng mô tả để dựng giao diện xem endpoint, điền request và thử operation. File sinh tự động giảm phần tài liệu phải chép tay, nhưng chỉ đáng tin nếu nó được tạo và rà cùng phiên bản triển khai. HAL Browser làm việc khác: nó bắt đầu từ một response HAL rồi đi theo các link mà service thực sự trả về, thay vì đoán trước mọi URL từ danh sách operation.

Vì vậy, Swagger UI giúp khám phá contract đã mô tả, còn HAL Browser khám phá đường đi giữa resource lúc chạy. Cả hai phụ thuộc vào provider xuất mô tả hoặc link và consumer hiểu định dạng đó; giao diện không chứng minh implementation khớp spec. Nếu API hiện tại không trả HAL link, browser không thể tự khám phá chúng. Bổ sung representation hoặc link hypermedia vào API đang dùng có thể làm thay đổi response mà client hiện tại dựa vào, nên cần thiết kế compatibility và rollout thay vì coi đó là một chỉnh sửa tài liệu đơn thuần.

### Checklist trước khi thêm khả năng browsing

- Mỗi API có mục đích, ranh giới và tên giúp consumer biết nó làm được gì.
- Chỉ chia khi các operation set phục vụ mục tiêu đủ độc lập; giữ định danh chung để nối các API liên quan.
- Dùng <code>OPTIONS</code> và <code>Allow</code> khi consumer có lý do cần khám phá method của target lúc chạy.
- Dùng <code>Link</code> hoặc media type hypermedia đã thống nhất để công bố trang tiếp theo, định dạng thay thế, resource liên quan và action.
- Giữ thông tin nghiệp vụ cần thiết trong representation, kể cả khi client không đọc metadata browsing.
- Kiểm tra rằng client và server có thư viện, cách version và mức hỗ trợ tương thích; chỉ đầu tư vào dynamic browsing khi consumer thật sự hưởng lợi.

Chương 11 khép lại bằng phần mở đầu Part 3: một API dù thân thiện vẫn phải phù hợp với quyền truy cập dữ liệu và operation; nó không nên làm hạ tầng quá tải hoặc rút pin điện thoại nhanh hơn mức chấp nhận được. Thiết kế còn phải tính đến bản chất dữ liệu, hệ thống và nghiệp vụ: file không phải dữ liệu thông thường, và hệ thống hay doanh nghiệp có thể không sẵn sàng suốt 24/7. Khi sửa API đã có, thay đổi bất cẩn có thể làm consumer mất khả năng dùng service.

Part 3 chia chủ đề thành bốn chặng. Chương 12 xem bảo mật qua độ nhạy dữ liệu, hành vi operation an toàn, tính toàn vẹn và quyền truy cập; chương 13 bàn về API hiệu quả, tối ưu thiết kế, cache và xử lý nhiều phần tử; chương 14 xét constraint đến từ dữ liệu, kiến trúc và nghiệp vụ; chương 15 tập trung vào sửa API mà vẫn bảo vệ consumer, gồm versioning và khả năng mở rộng. Đây là bản đồ nội dung, không phải bằng chứng rằng các cơ chế của những chương sau đã được audit trong block này. Có thể theo tiếp các note chuyên biệt về [bảo mật và giới hạn tài nguyên](/vi/notes/go/api-validation-security-and-resource-budgets/), [xác thực và phân quyền](/vi/notes/go/api-authentication-authorization-and-tenants/), [hiệu quả và cache](/vi/notes/go/api-caching-conditional-requests-and-negotiation/), [review thiết kế theo context](/vi/notes/go/api-guidelines-linting-and-design-reviews/), và [tiến hóa, versioning và deprecation](/vi/notes/go/api-evolution-versioning-and-deprecation/).


## 20. Đưa request đầu tiên vào một client Go

Giờ ta nối tài liệu với một thao tác cụ thể. Giả sử sandbox có <code>POST /v1/orders</code>, nhận mã sản phẩm và số lượng, rồi trả <code>201 Created</code> cùng mã đơn. Tài liệu phải cung cấp sandbox URL, cách lấy token, scope tạo đơn, request mẫu, response mẫu và lỗi có thể gặp. Đây là một client nhỏ dùng thư viện chuẩn Go:

~~~go
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type CreateOrderRequest struct {
	ProductID string `json:"productId"` 
	Quantity  int    `json:"quantity"`
}

type CreateOrderResponse struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

func createOrder(
	ctx context.Context,
	client *http.Client,
	baseURL string,
	token string,
	input CreateOrderRequest,
) (*CreateOrderResponse, error) {
	body, err := json.Marshal(input)
	if err != nil {
		return nil, fmt.Errorf("encode create-order request: %w", err)
	}

	requestCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(
		requestCtx,
		http.MethodPost,
		baseURL+"/v1/orders",
		bytes.NewReader(body),
	)
	if err != nil {
		return nil, fmt.Errorf("build create-order request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("send create-order request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated {
		errorBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		return nil, fmt.Errorf(
			"create order: %s: %s",
			resp.Status,
			strings.TrimSpace(string(errorBody)),
		)
	}

	var result CreateOrderResponse
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode create-order response: %w", err)
	}
	return &result, nil
}

func main() {
	client := &http.Client{Timeout: 5 * time.Second}
	_ = client // Reuse this client for requests; do not construct one per call.
}
~~~

Luồng code gắn với các chi tiết mà tài liệu cần giải thích:

1. <code>json.Marshal</code> chuyển input Go thành body theo contract.
2. <code>NewRequestWithContext</code> gắn deadline và cancellation vào request. Khi caller bỏ operation hoặc hết hạn, client có thể dừng chờ.
3. Token đi trong header xác thực; không in token ra log hay ghép vào URL.
4. <code>client.Do</code> trả lỗi transport riêng với response HTTP. Nếu server trả <code>401</code> hoặc <code>422</code>, đó vẫn là response cần đọc và xử lý, không phải lỗi transport.
5. Response body luôn được đóng. Nếu bỏ qua bước này, transport có thể không tái sử dụng connection như mong muốn.
6. Code kiểm tra status <code>201</code> đúng theo contract. Nó không giả định rằng mọi response 2xx đều có cùng body.

Trong ứng dụng thật, client nên được tái sử dụng; Go <code>http.Client</code> hỗ trợ dùng đồng thời và giữ connection state. Cấu hình timeout phù hợp với SLA, kích thước body và deadline phía gọi. Error body trong ví dụ bị giới hạn 64 KiB để không đọc không giới hạn dữ liệu từ server; hệ thống production nên decode error schema chính thức nếu API có cung cấp.

Ví dụ chưa có retry. Với <code>POST</code>, mất kết nối sau khi gửi request có thể khiến client không biết server đã tạo đơn hay chưa. Tự gửi lại có thể tạo đơn trùng. Chỉ retry nếu contract cho phép và có cơ chế nhận diện lần gửi—chẳng hạn idempotency key được API hỗ trợ—hoặc biết chắc request chưa được áp dụng. <code>Retry-After</code> là gợi ý thời gian chờ từ server cho một số response như <code>503</code>; nó không tự biến một thao tác không idempotent thành an toàn để gửi lại.

## 21. Một lần tích hợp thành công đi xa hơn status 201

Sau khi tạo đơn và nhận <code>ord_4821</code>, hướng dẫn nên cho biết cách đọc lại đơn, status nào có thể xuất hiện, và event/webhook nào báo hoàn tất nếu luồng cần chờ. Nếu hướng dẫn chỉ kết thúc ở <code>201</code>, người đọc biết một call đã thành công nhưng chưa biết cách hoàn thành nhiệm vụ của họ.

Với ví dụ này, người tích hợp có thể gọi <code>GET /v1/orders/ord_4821</code>, thấy <code>status: pending</code>, rồi chờ webhook hoặc polling theo hướng dẫn. Tài liệu cần nói điều kiện nào làm trạng thái đổi, bao lâu nên polling, lỗi nào có thể khắc phục và khi nào nên liên hệ support. Khi có thể, đặt request, response và identifier tương ứng cạnh nhau để người đọc theo được một giao dịch qua các bước.

Khi response có link <code>next</code> hoặc link tới resource liên quan, SDK có thể cung cấp đường dẫn đó một cách thuận tiện. Nhưng người dùng vẫn cần reference giải thích nghĩa của trạng thái và tác dụng nghiệp vụ, không chỉ thấy một URL.

## 22. Điều kiện thay đổi có thể làm câu trả lời đổi

Giữ nguyên thao tác tạo đơn nhưng thay một điều kiện: token có quyền đọc đơn nhưng thiếu scope tạo đơn. Request vẫn tới server, nhưng API có thể trả <code>403 Forbidden</code>. Hướng dẫn phải giúp người đọc phân biệt:

- <code>401</code>: thông tin xác thực không được chấp nhận hoặc không có;
- <code>403</code>: đã nhận diện caller nhưng quyền không đủ;
- lỗi validation: request không đáp ứng contract;
- lỗi mạng/timeout: chưa nhận được response đáng tin cậy;
- <code>429</code> hoặc <code>503</code>: có thể cần chờ, nhưng retry phải tôn trọng contract và trạng thái request.

Status code một mình chưa nói đủ nguyên nhân. Error schema nên có mã ổn định, thông tin để sửa request và request/correlation ID để tra log. Tài liệu hướng dẫn không nên khuyến khích lặp lại request mù quáng, nhất là khi body đã gửi và operation tạo dữ liệu.

## 23. Vì sao endpoint reference đầy đủ vẫn có thể thất bại

Reference trả lời chính xác một operation hoạt động thế nào. Tích hợp thành công lại cần nối operation với credential, môi trường, thứ tự call, dữ liệu, trạng thái, lỗi và nhu cầu kinh doanh của consumer. Vì thế, một trang endpoint dù đầy đủ vẫn có thể chưa trả lời được:

- Tôi có đủ quyền và đang gọi đúng môi trường không?
- Operation nào cần chạy trước, và dữ liệu trả về được dùng ở đâu?
- Request mẫu này có thể dùng nguyên trong sandbox không?
- Sau timeout, tôi biết tài nguyên đã được tạo chưa?
- Lỗi nào sửa input, lỗi nào yêu cầu quyền, lỗi nào cần chờ?
- Tôi lấy tài liệu tiếp theo hoặc hỗ trợ ở đâu?

Để cải thiện trải nghiệm, hãy theo dấu một use case hoàn chỉnh như một developer mới: tìm trang đầu, cài SDK hoặc chuẩn bị request, xin quyền, gọi API, hiểu response, xử lý lỗi thường gặp và hoàn thành mục tiêu. Mỗi bước dừng lại vì thiếu thông tin là một nơi nên sửa tài liệu, SDK hoặc thiết kế API.

## 24. Tự kiểm tra

Một nhóm có reference cho <code>POST /payments</code>, SDK Go được generate, nhưng người mới không biết lấy sandbox token, response mẫu không khớp schema, còn ví dụ lỗi <code>503</code> bảo gửi lại ngay cả khi request là <code>POST</code>. Hãy chỉ ra ba điểm cần sửa trước khi thêm framework mới.

### Gợi ý trả lời

1. Thêm Getting Started ngắn với sandbox URL, cách lấy credential, scope, request chạy được và response dự kiến để giảm TTHW.
2. Sửa hoặc tạo lại response example để nó qua schema validation và phản ánh đúng contract; ví dụ tự mâu thuẫn làm người đọc không biết tin schema hay mẫu.
3. Bỏ chỉ dẫn retry mù. Với <code>POST</code>, phải biết thao tác đã được áp dụng chưa hoặc có idempotency mechanism được API hỗ trợ; <code>Retry-After</code> chỉ chỉ thời gian chờ, không đảm bảo việc lặp lại request an toàn.

Framework không giải quyết thiếu credential, ví dụ sai hay semantics retry không rõ. Trước tiên cần làm cho contract, happy path và failure path dễ hiểu; sau đó mới quyết định abstraction nào giúp use case lặp lại.

## 25. Ghi nhớ bằng một mô hình

Trải nghiệm tích hợp có thể được nhìn như một chuỗi có thể kiểm tra:

<code>tìm thấy API → hiểu mục đích → lấy quyền → thử request → hiểu response → hoàn tất use case → vận hành khi có lỗi</code>

Landing page và tags giúp tìm; Getting Started rút ngắn bước đầu; reference giải thích operation; SDK và snippets giảm boilerplate; sandbox, tester và mock giúp thử; schema, examples và functional checks làm contract rõ hơn; changelog và ownership giữ tài liệu đúng khi API đổi. Không một artifact nào thay thế cả chuỗi.

Khi một developer bị kẹt, hãy tìm bước cụ thể đang thiếu dữ kiện. Có thể sửa docs, bổ sung một sample, làm rõ error, thêm một scope hoặc điều chỉnh operation. Cách chẩn đoán này tránh phản xạ thêm SDK hoặc framework trước khi hiểu nguyên nhân.

## Nguồn đọc

- Arnaud Lauret, *Designing Web APIs*, chương 9 “Developer Resources”, tr. 163–184.
- *Designing Web APIs*, Chapter 6, PDF p.110: modular SDK components as a way to avoid making an application include capabilities it does not use. Facebook Android SDK is a publication-era example, not a current dependency recommendation.
- Arnaud Lauret, *Designing Web APIs*, Chapter 6, physical PDF pp.127–130 (printed pp.113–116): rate-limit rollout, SDK support for rate limits and pagination, compression, client-side caching, error handling/backoff, SDK practices, and reducing unnecessary calls. Provider and package examples are edition-era examples.
- Arnaud Lauret, *The Design of Web APIs*, Second Edition, chương 11 “Designing user-friendly, interoperable APIs”, tr. 253–264; chương 19 “Enriching API design artifacts”, tr. 463–484. Lời giải bài tập 11.1–11.2 và 19.1–19.2 ở phụ lục, tr. 504–505 và 520–521. Số trang ở đây là số in trong sách; các tệp PDF có số trang vật lý lệch theo phần mở đầu.
- Sam Newman, *Building Microservices*, chương 11, PDF vật lý pp.261–263: Swagger và HAL Browser minh họa hai cách khác nhau để developer khám phá contract được mô tả và link hypermedia khi chạy.
- [OpenAPI Specification v3.1.0](https://spec.openapis.org/oas/v3.1.0.html): §§4.8.1–4.8.2, 4.8.10.1, 4.8.11 và 4.8.22 xác nhận `info.summary`, mô tả Markdown, `externalDocs`, thứ tự tag, `operationId` duy nhất và các trường trong Figure 19.3–19.6.
- [OpenAPI Specification v3.2.1](https://spec.openapis.org/oas/v3.2.1.html): operation IDs, thứ tự tags, schema dialect, examples và external documentation.
- [JSON Schema Draft 2020-12: Validation](https://json-schema.org/draft/2020-12/json-schema-validation): các ràng buộc kiểu, giới hạn, pattern và enum.
- [JSON Schema: Conditional schema validation](https://json-schema.org/understanding-json-schema/reference/conditionals): <code>if</code>/<code>then</code>/<code>else</code>, <code>dependentRequired</code> và <code>dependentSchemas</code>.
- [JSON Schema: Boolean schema combination](https://json-schema.org/understanding-json-schema/reference/combining): <code>allOf</code>, <code>anyOf</code>, <code>oneOf</code> và <code>not</code>.
- [JSON Schema: Annotations](https://json-schema.org/understanding-json-schema/reference/annotations): <code>default</code> là annotation, không tự điền dữ liệu thiếu.
- [Arazzo Specification v1.1.0](https://spec.openapis.org/arazzo/latest.html): mô tả workflow gồm các bước gọi API và quan hệ phụ thuộc.
- [AsyncAPI Initiative](https://www.asyncapi.com/docs): mô tả API dựa trên message bất đồng bộ.
- [Postman Collections](https://learning.postman.com/docs/use/use-collections/create-collections) và [chạy collection](https://learning.postman.com/docs/collections/running-collections/running-collections-overview): lưu request và thực thi chuỗi request theo thứ tự.
- [Postman mock servers](https://learning.postman.com/latest-v-12/docs/design-apis/mock-apis/mock-servers/from-a-collection): mock trả example đã lưu phù hợp với request; đây là lựa chọn công cụ cụ thể, cần kiểm tra khả năng và cấu hình hiện hành.
- [Spectral built-in OpenAPI rules](https://github.com/stoplightio/spectral/blob/develop/docs/reference/openapi-rules.md): ruleset có rule kiểm tra `operationId` và tính duy nhất; tên, severity và cấu hình cần đối chiếu với đúng version mà dự án dùng.
- [Go package net/http](https://pkg.go.dev/net/http): request context, client, response body và hành vi của HTTP client.
- [Go Modules Reference](https://go.dev/ref/mod): module là đơn vị gồm các package được phát hành, version và phân phối cùng nhau; dùng làm ví dụ về cách phân phối SDK theo hệ sinh thái Go.
- [Go: Canceling in-progress operations](https://go.dev/doc/database/cancel-operations): cách context truyền deadline và cancellation trong chuỗi xử lý.
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html): §§8.3 và 12.5.1 về <code>Content-Type</code> và <code>Accept</code>; §§9.3.7, 10.2.1 và 15.5.6 về <code>OPTIONS</code>, <code>Allow</code> và <code>405</code>; §9.2.2 về tính idempotent và retry.
- [RFC 8288, Web Linking](https://www.rfc-editor.org/rfc/rfc8288.html): §§3 và 5 về cú pháp, quan hệ liên kết và cân nhắc bảo mật của header <code>Link</code>.

Các ví dụ minh họa một hợp đồng giả định. Khi dùng trong dự án thật, hãy thay host, schema, scope, status và retry behavior bằng contract đã công bố của chính API.

- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.542–543 (printed pp.504–505), Exercises 11.1–11.2: xem cách phân nhóm API và đặt tên có ý nghĩa như một ví dụ thiết kế có thể chuyển thành rationale trong tài liệu API.
- *The Design of Web APIs, Second Edition*, Appendix 18, physical PDF pp.558–559 (printed pp.520–521), Exercises 19.1–19.2: sắp xếp nhóm operation bằng danh sách tag gốc, gắn tag cho từng operation, rồi làm giàu speed schema bằng format, giới hạn, default, enum, giới hạn mảng, reference và một tiểu mục Markdown dành cho implementer.

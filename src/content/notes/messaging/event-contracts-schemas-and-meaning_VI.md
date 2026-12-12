---
title: "Mã hóa event và tiến hóa schema"
category: "Messaging"
tags: ["messaging", "event-driven", "schema-evolution", "serialization", "privacy"]
description: "Theo một event từ object trong chương trình thành bytes được lưu lâu dài, rồi giải mã và replay qua nhiều phiên bản producer, consumer và schema."
updated: 2026-11-26
translationKey: "messaging/event-contracts-schemas-and-meaning"
draft: false
---

Một producer ghi `OrderPriced` vào event log. Khi phát sinh event, `totalAmount` là tiền **trước thuế**. Vài tháng sau, đội sản phẩm đổi field đó thành tiền **sau thuế**, nhưng không đổi tên, kiểu hay schema. Consumer cũ vẫn giải mã được message; dashboard vẫn chạy; replay cũng không báo lỗi. Chỉ có con số báo cáo trở nên sai.

Tình huống này cho thấy có nhiều tầng khác nhau: giá trị trong chương trình, cách mã hóa thành bytes, schema mô tả cấu trúc, quy tắc validation và ý nghĩa nghiệp vụ. Schema giúp hai phía hiểu cấu trúc; nó không tự bảo đảm hai phía đang nói cùng một sự thật. Bài này đi từ encoding đến replay và cách tiến hóa một event đã trở thành lịch sử lâu dài.

Bài [message, command và event: nói đúng ý nghĩa dữ liệu](/vi/notes/messaging/messages-commands-events-and-contracts/) đã giải thích event contract gồm dữ liệu và điều kiện phát. Bài [tiến hóa API và versioning](/vi/notes/go/api-evolution-versioning-and-deprecation/) tập trung vào client/server; bài này dùng lại khái niệm tương thích nhưng nhìn từ event log, nơi dữ liệu cũ thường còn được đọc nhiều năm sau.

Một câu hỏi về contract xuất hiện khi consumer cần thêm dữ liệu ngoài những gì event mang theo. Ở trang 191 của *Microservices Patterns*, `OrderCreated` có thể chỉ cho consumer biết `orderId`; consumer cần chi tiết đơn hàng thì phải gọi Order Service, thêm một round trip và phụ thuộc runtime vào service sở hữu dữ liệu. Sang trang 192, sách minh họa **event enrichment**: event có thể mang sẵn các chi tiết mà consumer thường cần, như line item, thông tin giao hàng/thanh toán và nhà hàng. Consumer đỡ phải đọc lại dữ liệu, nhưng event class phải đổi khi nhu cầu thay đổi; nhiều consumer cùng dùng event có thể khiến một thay đổi lan tới nhiều chỗ, và cố đáp ứng mọi trường hợp riêng lẻ có thể làm payload phình ra. Listing 5.15 ở PDF p208 cho một biến thể cụ thể: `OrderCreatedEvent` mang consumer ID, restaurant ID, line items, tổng tiền và tên nhà hàng. Hãy chọn dữ liệu theo fact mà producer sở hữu và những cách dùng có thật; không cần nhét toàn bộ aggregate hay database vào event. Bài [topology hướng sự kiện và quyền sở hữu dữ liệu](/vi/notes/messaging/event-driven-topologies-and-data-ownership/) nói thêm về consumer dựng bản sao do mình sở hữu.

## 1. Event có thể sống lâu hơn phiên bản code tạo ra nó

Khi service đang chạy, nó giữ các struct hoặc object trong bộ nhớ. Khi ghi một event vào broker, file hay database, hệ thống phải biến giá trị đó thành một chuỗi byte có thể truyền và lưu. Consumer sau này đọc byte rồi dựng lại dữ liệu mà chương trình của nó hiểu được.

Code thay đổi qua từng lần deploy; bytes đã ghi thường vẫn nằm đó. Một consumer mới có thể phải đọc event do nhiều thế hệ producer tạo ra. Một lần rebuild projection có thể đọc lại hàng tỷ record với parser và business logic hiện tại. Vì vậy, event contract không chỉ là thỏa thuận giữa hai process đang chạy cùng lúc; nó còn là thỏa thuận giữa code hôm nay và dữ liệu của quá khứ.

## 2. Tách năm tầng thường bị gọi chung là “schema”

Hãy phân biệt:

| Tầng | Câu hỏi | Ví dụ |
|---|---|---|
| Giá trị | Sự kiện ghi nhận điều gì? | Tổng tiền là trước hay sau thuế? |
| Kiểu trong chương trình | Code biểu diễn giá trị thế nào? | `int64`, decimal, enum hay struct? |
| Encoding | Giá trị biến thành bytes ra sao? | JSON text, Protocol Buffers, Avro |
| Schema | Những field/kiểu nào được phép có mặt? | `order_id` bắt buộc, `currency` là chuỗi |
| Semantics | Các field và điều kiện phát có nghĩa gì? | Event được phát sau khi nào; tiền gồm thuế nào? |

Đổi encoding có thể giữ nguyên schema; đổi schema có thể giữ nguyên ý nghĩa; và đổi ý nghĩa có thể phá consumer dù ba tầng đầu không đổi. Khi thấy từ “tương thích”, hãy hỏi cụ thể đang nói parser có đọc được bytes không, validator có chấp nhận cấu trúc không, hay ứng dụng vẫn đưa ra quyết định đúng.

## 3. Giải mã cần một cách hiểu khớp với bytes

Giả sử producer tuần tự hóa `{ "orderId": "O-81", "total": 120 }`. Consumer cần biết đây là JSON object, `total` có kiểu gì, đơn vị là gì và field bị thiếu được xử lý ra sao. Tên key chỉ cung cấp một phần thông tin.

Với encoding có schema ngoài, bytes đôi khi không chứa tên field hay kiểu đầy đủ. Consumer cần schema writer đã tạo ra chúng, rồi mới áp quy tắc đọc của phiên bản hiện tại. Nếu chọn sai schema, cùng dãy bytes có thể thành giá trị khác mà không có lỗi cú pháp rõ ràng. Bởi vậy schema ID/version phải được truyền hoặc có thể tra cứu đáng tin cậy, và đường đọc phải biết xử lý khi schema không tồn tại hay không khả dụng.

Kafka cho thấy ranh giới này rất rõ: broker giữ payload như một dãy bytes và không tự biết schema hay ý nghĩa nghiệp vụ của chúng. Producer và consumer có thể dùng một schema chung để diễn giải payload; một kho schema dùng chung giúp hai phía tìm đúng mô tả mà không phải nhúng toàn bộ schema vào mỗi record. Cách đó giảm sự phụ thuộc trực tiếp giữa các đội, nhưng thêm một dịch vụ và chính sách tương thích cần vận hành. Kho schema cũng không thể tự xác nhận rằng hai phiên bản vẫn ghi cùng một sự thật nghiệp vụ. Xem thêm phần [schema trong producer Kafka](/vi/notes/messaging/kafka-producer-batching-partitioning-and-compression/) để hiểu đường serialize/deserialize và vai trò của registry.

## 4. JSON dễ quan sát nhưng cú pháp không phải contract hoàn chỉnh

JSON giúp con người đọc payload, ghi log và thử bằng công cụ phổ biến. Các key vẫn có trong văn bản nên một consumer thường có thể bỏ qua key chưa biết. Đổi lại, producer và consumer vẫn phải thỏa thuận về kiểu, trường bắt buộc, `null`, đơn vị số, format thời gian và hành vi khi giá trị vắng mặt.

JSON number không tự nói đó là tiền, số nguyên lớn, phần trăm hay số đo chính xác. Một consumer chuyển qua runtime dùng IEEE-754 có thể không giữ chính xác mọi số nguyên lớn. Nếu cần số thập phân chính xác, hãy định nghĩa representation và độ chính xác rõ ràng, chẳng hạn integer theo đơn vị nhỏ nhất hoặc decimal có quy tắc đã công bố; đừng dựa vào cách một thư viện tình cờ parse.

## 5. JSON Schema kiểm tra cấu trúc, không định nghĩa toàn bộ cách tiến hóa

JSON Schema có thể ràng buộc kiểu, required fields, range và cấu trúc object. Schema cũng có thể cho phép key lạ hoặc đóng object để từ chối key ngoài danh sách. Cấu hình `additionalProperties` là một phần của quyết định đó. JSON Schema hiện hành là bản 2020-12; tài liệu đặc tả tách phần Core và Validation, nên validation keyword không đồng nghĩa một chính sách compatibility hoàn chỉnh ([JSON Schema specifications](https://json-schema.org/specification)).

Schema hợp lệ vẫn có thể không tương thích với consumer đang chạy. Ngược lại, thay đổi có thể qua một công cụ diff nhưng làm đổi cách hiểu field. Hãy xem riêng: schema nào kiểm tra payload, quy tắc nào so sánh schema writer/reader, và quy tắc nào bảo vệ business meaning. Ba việc có thể dùng cùng một pipeline nhưng trả lời ba câu hỏi khác nhau.

## 6. Binary không tự nhiên có schema hoặc semantics

“Binary” chỉ mô tả cách bytes được bố trí; nó không đảm bảo payload nhỏ, nhanh hay tự mô tả. Một định dạng như MessagePack vẫn có thể ghi key name cùng value để consumer tra cứu. Định dạng khác có thể bỏ key và dựa vào schema ngoài để diễn giải.

Một số định dạng gắn với object model và runtime của riêng ngôn ngữ; producer và consumer khác ngôn ngữ khó dùng chung, còn giải mã object tùy ý từ nguồn không tin cậy có thể mở ra rủi ro ngoài việc đọc dữ liệu. Khi đổi một field từ chuỗi sang số, JSON có thể biểu diễn cả hai nhưng code consumer vẫn có thể lỗi. Với binary encoding, đổi thứ tự field hoặc cách mã hóa kiểu có thể khiến byte sequence bị diễn giải sai. Cần đọc luật wire format và quy tắc evolution của đúng định dạng, không suy ra độ an toàn từ chữ “binary” hay từ việc bytes vẫn parse được.

## 7. Protocol Buffers dùng field number trên wire

Trong Protocol Buffers, field number nhận diện field trong binary message; tên field chủ yếu phục vụ người đọc schema/code. Vì thế field number là một phần bền vững của contract: thêm field mới cần chọn số chưa dùng; xóa field thì nên reserve số và tên; không dùng lại số đã xóa vì bytes lịch sử có thể bị diễn giải nhầm.

Proto3 giữ unknown fields khi đọc rồi serialize lại một binary message, nhưng thông tin đó có thể mất nếu chuyển qua JSON hoặc copy từng field vào object mới. Một field mới có thể wire-compatible mà vẫn làm application code hỏng nếu consumer có `switch` enum không có nhánh cho giá trị mới. Các giới hạn và cách xử lý unknown fields được mô tả trong [Proto3 language guide](https://protobuf.dev/programming-guides/proto3/); nguyên tắc tránh đổi field type được nêu trong [Protobuf best practices](https://protobuf.dev/programming-guides/dos-donts/).

Từ “wire-compatible” chỉ nói chuyện đọc/ghi theo format cụ thể; nó không hứa rằng mọi ngôn ngữ, generated code, JSON gateway, relay và business rule đều xử lý thay đổi an toàn.

## 8. Avro dùng schema writer và schema reader

Với Avro, consumer cần biết **writer schema** đã tạo bytes. Sau đó nó có thể áp **reader schema** mà phiên bản code hiện tại mong đợi. Resolution đối chiếu field theo tên; field writer có mà reader không biết có thể được bỏ qua; field reader cần nhưng writer không có có thể nhận default nếu reader schema khai báo default.

Default được dùng khi đọc/resolution để lấp field thiếu; nó không có nghĩa producer đã ghi giá trị ấy vào record cũ. Nếu default là `"USD"`, lịch sử thiếu currency không chứng minh đơn hàng thực tế từng dùng USD. Quy tắc aliases và resolution phụ thuộc cặp writer/reader schema; xem [Avro specification](https://avro.apache.org/docs/current/specification/). Đây là lý do Avro phù hợp với luồng dữ liệu có schema được quản lý, nhưng cũng khiến schema identity và registry trở thành một phần của khả năng đọc.

## 9. Chọn format theo vòng đời dữ liệu và các bên đọc

Không có một format tốt nhất cho mọi hệ thống. Cân nhắc ngôn ngữ producer/consumer, khả năng đọc bằng mắt, kích thước, code generation, schema resolution, compatibility tooling, lưu trữ lịch sử và cách xử lý unknown fields. JSON có lợi thế tương tác rộng; Protocol Buffers có wire contract dựa trên số field; Avro hỗ trợ resolution giữa writer và reader schemas.

Đây là lựa chọn hệ thống, không phải cuộc thi benchmark đơn lẻ. Một định dạng gọn hơn có thể tăng yêu cầu quản trị schema; JSON dễ đọc hơn có thể tạo ambiguity về số và `null`; generated code có thể bắt lỗi hình dạng nhưng không hiểu ngữ nghĩa business. Đặt ranh giới mà team có thể vận hành và replay ổn định.

Kafka Guide đối chiếu JSON và XML như những định dạng dễ dùng, dễ đọc nhưng không tự cung cấp cách xử lý kiểu dữ liệu vững chắc hay quy tắc tương thích giữa các phiên bản schema. Sách giới thiệu Avro, ban đầu được phát triển cho Hadoop, như một cách mã hóa gọn, có kiểu dữ liệu rõ và giữ schema bên ngoài payload. Trong cách dùng sách mô tả, có thể đổi schema mà không phải tạo lại code cho mỗi thay đổi; schema ghi và schema đọc cũng hỗ trợ tương thích ngược lẫn xuôi khi quy tắc resolution cho phép. Đây là khả năng cần cấu hình và dùng đúng, không phải lời hứa rằng mọi thay đổi đều tương thích.

## 10. Tương thích luôn có một phía ghi và một phía đọc

Đừng nói “schema mới tương thích” nếu chưa nêu ai ghi dữ liệu và ai đọc. Với event log có lịch sử, ít nhất phải xét hai đường:

| Tình huống | Câu hỏi cần trả lời |
|---|---|
| Producer mới → consumer phiên bản cũ | Consumer đang triển khai có đọc event mới và xử lý đúng không? |
| Producer cũ → consumer mới | Code mới có đọc được sự kiện lịch sử và giá trị thiếu không? |
| Producer mới → replay reader mới | Projection dựng lại có giải thích đúng bytes cũ lẫn mới không? |
| Event đi qua relay | Thành phần trung gian có giữ field/enum chưa biết không? |

Tên forward/backward compatibility thường được định nghĩa theo quan điểm công cụ hoặc nhà cung cấp. Dễ tránh nhầm nhất là nói rõ phiên bản writer và reader, rồi kiểm tra cặp nào được hỗ trợ. Bài [tiến hóa API và versioning](/vi/notes/go/api-evolution-versioning-and-deprecation/) đi sâu thêm vào ma trận này ở ranh giới API.

## 11. Rolling deploy khiến code cũ và mới cùng tồn tại

Trong một đợt triển khai dần, producer/consumer phiên bản cũ và mới có thể cùng hoạt động. Hệ thống còn có thể rollback, chạy worker nền chậm hơn hoặc giữ consumer offline nhiều tuần. Thay đổi an toàn phải tính cả các phiên bản thực sự còn đọc/ghi chứ không chỉ phiên bản mới nhất trên nhánh chính.

Ví dụ thêm `taxAmount` có thể an toàn nếu producer cũ chưa gửi field, reader mới có hành vi xác định khi field vắng, reader cũ bỏ qua field mới, và code trung gian không làm rơi nó. Nhưng nếu consumer phiên bản cũ từ chối key lạ hoặc dựa vào `totalAmount` cũ, việc thêm field không đủ để rollout an toàn.

## 12. Dữ liệu tồn tại sau khi code tạo ra nó biến mất

Event log, kho lưu trữ, backup, dead-letter topic và snapshot có thể giữ payload lâu hơn vòng đời một service. Việc xóa một phiên bản schema khỏi repository không xóa bytes đã ghi; xóa một schema khỏi registry còn có thể làm mất thông tin cần giải mã payload cũ.

Trước khi thu hồi schema, format hoặc decoder, hãy kiểm kê nơi lưu dữ liệu, thời gian retention, backup, consumer archive và yêu cầu replay. Giữ đủ khả năng diễn giải lịch sử trong thời hạn đã cam kết. Nếu không thể đọc event cũ nữa, hãy nói rõ khoảng lịch sử nào không còn dùng để dựng lại projection hay điều tra sự cố.

## 13. Replay thay đổi cả tuổi dữ liệu lẫn phiên bản logic

Replay thường dùng code hiện tại để xử lý event từ quá khứ. Điều đó có thể hữu ích khi sửa bug, nhưng kết quả mới không nhất thiết trùng projection từng chạy trước đó: decoder có thể thay, default mới có thể xuất hiện, business rule có thể cập nhật và external lookup có thể trả kết quả khác.

Một replay đáng tin cậy cần biết schema gốc, phiên bản logic hoặc cách xác định sự thay đổi, thứ tự event liên quan, và liệu side effect có được tắt/định danh lại hay không. Với projection có thể dựng lại, chạy sang output mới rồi đối chiếu thường an toàn hơn ghi đè trực tiếp. Với workflow phát gọi ra ngoài, replay phải tránh gửi lại lệnh thanh toán/email như thể đó là lần đầu. Xem [workflow và saga](/vi/notes/system-design/saga-concurrency-and-recovery/) cho cách quản lý trạng thái dài hạn.

## 14. Relay có thể làm mất dữ liệu mà nó không hiểu

Một gateway cũ đọc message mới, dựng object chỉ chứa các field quen thuộc rồi serialize lại có thể làm rơi field unknown. Lượt xử lý trực tiếp ban đầu vẫn thành công; mất dữ liệu lộ ra khi message được chuyển tiếp, lưu lại hoặc gửi sang một service khác.

Nếu một thành phần chỉ định tuyến event, hãy cân nhắc giữ nguyên bytes/schema metadata thay vì deserialize rồi serialize lại. Nếu cần chỉnh payload, dùng runtime/format có thể bảo toàn unknown fields và kiểm tra điều đó qua đường đi thực tế, đặc biệt khi đổi binary sang JSON. “Parser bỏ qua field lạ” và “relay giữ lại field lạ” là hai năng lực khác nhau.

## 15. Giá trị enum mới là một trường hợp riêng

Một object có thể giữ field lạ nhưng vẫn không biết phải làm gì với enum lạ. `status=RECONCILING` có thể parse thành giá trị số hoặc chuỗi, song consumer cần quyết định: giữ nguyên và trì hoãn, đưa vào quarantine, hay từ chối xử lý. Gộp mọi giá trị chưa biết thành `FAILED` biến một trạng thái mới thành sự thật sai.

Thiết kế default cho enum phải an toàn và có nghĩa. Giá trị `UNKNOWN` chỉ hữu ích nếu consumer phân biệt được “producer thực sự gửi UNKNOWN” với “decoder không hiểu giá trị mới”. Với Protocol Buffers, hành vi generated enum và JSON representation phụ thuộc ngôn ngữ/format; kiểm tra tài liệu runtime và đường truyền tương ứng.

Sách khuyến nghị chọn định dạng có cách xử lý enum chưa biết như Protocol Buffers hoặc Avro, thay vì để mỗi consumer tự đoán. Đây không phải cam kết rằng mọi runtime sẽ giữ và xử lý giá trị đó giống nhau: hãy kiểm tra đường đi thực tế qua generated code, JSON bridge và consumer, rồi quy định rõ giữ lại, trì hoãn, quarantine hay từ chối.

## 16. Đổi tên, xóa và đổi kiểu đều có bóng dài trong lịch sử

Đổi tên field có thể tương đương xóa field cũ rồi thêm field mới nếu encoding nhận diện theo tên; trong Avro aliases có thể giúp reader resolution. Trong ProtoBuf, đổi tên field mà giữ number có thể giữ wire bytes nhưng ảnh hưởng code/schema, JSON name và công cụ khác. Xóa field thường để lại dữ liệu cũ; tái dùng tag có thể khiến reader hiểu bytes theo field mới.

Đổi `int32` sang `int64` không tự an toàn chỉ vì mọi giá trị hiện tại còn nằm trong range nhỏ. Dữ liệu tương lai có thể vượt range; generated code có thể đổi type; format JSON hoặc intermediary có thể làm tròn. Đánh giá wire format, range, ngôn ngữ, API JSON, consumer phiên bản cũ và replay trước khi thay kiểu.

## 17. Missing, null và default có thể kể ba câu chuyện

Một field có thể không xuất hiện vì producer cũ chưa biết nó; xuất hiện với `null` vì không có giá trị; hoặc xuất hiện với giá trị default vì producer đã xác nhận giá trị đó. Ba trạng thái không phải lúc nào cũng tương đương.

Trong event nghiệp vụ, “chưa biết thuế”, “không áp dụng thuế” và “thuế bằng 0” thường khác nhau. Nếu consumer tự lấp missing bằng zero, báo cáo có thể gộp dữ liệu chưa rõ với giao dịch không chịu thuế. Ghi nghĩa của missing/null/default trong contract và chọn representation có thể giữ các trạng thái quan trọng.

## 18. Schema registry quản lý metadata, không quyết định sự thật

Registry có thể lưu schema theo ID/version, kiểm tra thay đổi theo một compatibility policy và giúp producer/consumer dùng cùng nguồn metadata. Nó làm giảm khả năng mỗi team tự đoán schema nhưng không tự sửa semantics, không đảm bảo mọi consumer đã nâng cấp, và không chứng minh replay với dữ liệu cũ sẽ cho kết quả đúng.

Cần quyết định ai được publish, policy nào áp dụng, cách rollback schema, quyền xóa, cách khôi phục registry, và consumer xử lý khi không tra được schema. Registry là dependency trong đường đọc; giám sát latency/lỗi lookup, cache và fallback. Đừng dùng “schema đăng ký thành công” như bằng chứng event phù hợp nghiệp vụ.

## 19. Code generation bắt lỗi hình dạng, không thay kiểm tra nghiệp vụ

Generated types giúp producer và consumer dùng field/enum nhất quán; compiler có thể phát hiện đổi type hoặc API generated. Nhưng codegen không biết `totalAmount` bao gồm thuế hay chưa, event được phát trước hay sau khi reservation thành công, hay giá trị nào hợp lý đối với domain.

Dùng nhiều tầng kiểm tra với mục tiêu riêng: schema validation cho payload, compatibility checker cho cặp schema, contract test cho hành vi producer/consumer, và business invariant cho semantics. Ví dụ, test có thể xác nhận một `OrderPriced` sau thuế thỏa `total = subtotal + tax` trong trường hợp quy tắc thuế xác định. Công cụ tự động nên bắt lỗi cơ học; người sở hữu domain phải định nghĩa điều đúng.

## 20. Không đổi schema vẫn có thể đổi nghĩa event

Giả sử `totalAmount` là integer theo VND. Tên field, type, requiredness và encoding đều không đổi. Producer trước đây cộng tiền hàng trước thuế; bây giờ cộng thêm VAT trước khi ghi. Mọi schema checker đều có thể báo “không thay đổi”. Consumer vẫn parse thành số nguyên chính xác.

Nhưng consumer cộng lại doanh thu, tính VAT lần nữa hoặc so với hệ thống kế toán sẽ cho kết quả sai. Cấu trúc trả lời “giá trị nào có thể được truyền”; semantics trả lời “producer khẳng định điều gì”. Contract cần định nghĩa đơn vị, phép tính, thời điểm chốt giá, thuế/chiết khấu bao gồm những gì và trigger tạo event.

## 21. Worked example: total đổi từ trước thuế sang sau thuế

Dữ liệu dưới đây hoàn toàn giả định. Ban đầu `OrderPriced.v1` ghi `totalAmount=100000`, nghĩa là tổng trước thuế theo VND. Consumer Analytics lưu giá trị này vào cột `net_sales`. Sau khi đổi, producer vẫn phát cùng event schema nhưng ghi `110000`, bao gồm 10.000 tiền thuế.

| Phiên bản producer | Bytes/schema | Ý nghĩa producer | Kết quả consumer phiên bản cũ |
|---|---|---|---|
| Trước thay đổi | `totalAmount: 100000` | Trước thuế | Ghi `net_sales=100000` |
| Sau thay đổi | `totalAmount: 110000` | Sau thuế | Ghi `net_sales=110000`, âm thầm sai 10.000 |

Khi replay toàn bộ log bằng consumer hiện tại, nó không biết record nào dùng định nghĩa cũ nếu event không có version hoặc field phân biệt. Nếu nó coi tất cả là sau thuế, lịch sử trước đổi bị hiểu sai; nếu coi tất cả là trước thuế, dữ liệu mới bị hiểu sai. Không có lỗi decode nào cảnh báo.

## 22. Thay đổi an toàn cần giữ được sự thật lịch sử

Trước khi phát event mới, xác định đã có record cũ nào được lưu, consumer nào dùng `totalAmount`, và projection nào sẽ replay chúng. Sau đó chọn cách biểu diễn phân biệt được ý nghĩa. Có thể tạo field rõ hơn như `subtotalAmount` và `taxAmount`, thêm một field có nghĩa mới trong version contract, hoặc tạo event type/stream mới khi fact thực sự khác. Không có chiến lược version duy nhất phù hợp mọi log.

Không đổi định nghĩa cũ rồi giả vờ event lịch sử đã mang nghĩa mới. Nếu cần chuyển projection, migration có thể dùng mốc thời gian/contract version đáng tin cậy, backfill rõ ràng, chạy đối chiếu rồi chuyển consumer; khi không thể xác định ranh giới, phải chấp nhận rằng dữ liệu mơ hồ cần xử lý riêng thay vì bịa độ chính xác.

## 23. Field version chỉ hữu ích nếu có chính sách đọc

Một `schemaVersion=2` có thể giúp chọn decoder, nhưng consumer vẫn cần biết hỗ trợ version nào, xử lý version chưa biết ra sao và liệu có thể nâng cấp qua trung gian. Version được viết vào metadata nhưng không đi theo event khi archive/replay sẽ mất tác dụng.

Có thể version theo schema ID, event type, stream hoặc payload; mỗi cách có trade-off. Tránh chỉ tăng số version khi cấu trúc đổi mà không định nghĩa compatibility và semantics. Với event immutable, version nên giúp diễn giải record ban đầu chứ không làm nó thay đổi ý nghĩa theo schema “mới nhất”.

## 24. Event lan truyền dữ liệu nhạy cảm rộng hơn một request

Một field được đưa vào event có thể được sao chép sang nhiều consumer, topic, data lake, backup và môi trường phân tích; mỗi bản có retention và quyền truy cập riêng. Vì vậy, thêm email, địa chỉ hoặc token vào event là quyết định về vòng đời và phạm vi dữ liệu, không đơn giản là tiện cho consumer.

Chỉ đưa field cần cho purpose đã xác định. Với dữ liệu có thể thay đổi hoặc cần quyền truy cập riêng, một reference có kiểm soát đôi khi phù hợp hơn; nhưng reference tạo dependency mới, và nếu object bị sửa/xóa thì replay có thể không còn tái tạo được kết quả. Đánh giá giữa payload snapshot, pointer bất biến, và truy vấn nguồn có thẩm quyền theo mục tiêu của event.

## 25. Retention và xóa dữ liệu cần tính toàn bộ bản sao

Event bất biến giúp tái dựng và kiểm toán, nhưng xung đột với yêu cầu sửa/xóa dữ liệu hoặc giới hạn lưu trữ khi payload chứa thông tin cá nhân. Một tombstone trong stream không tự xóa bản sao trong consumer database, backup, export hay analytics warehouse.

Hãy lập data map: field nào được xử lý, qua thành phần nào, ai sở hữu, action nào được thực hiện và bản sao sống bao lâu. NIST Privacy Framework đặt các mục tiêu như manageability và disassociability; áp chúng vào event architecture là một **suy luận thiết kế**, không phải kết luận pháp lý về thời hạn xóa. Cách giảm rủi ro có thể gồm không đưa trực tiếp dữ liệu nhạy cảm vào log, lưu reference/token có thể thu hồi, tách dữ liệu nhận diện khỏi event fact, và thiết kế quy trình xóa có thể tìm tất cả bản sao. Xem [NIST Privacy Framework](https://www.nist.gov/system/files/documents/2020/01/16/NIST%20Privacy%20Framework_V1.0.pdf).

## 26. Bốn dòng dữ liệu cần đặt cạnh nhau

Cùng một schema có thể đi qua nhiều ranh giới với yêu cầu khác nhau:

| Đường đi | Điểm cần tập trung |
|---|---|
| Event log | Dữ liệu cũ, replay, retention và consumer offline |
| Database | Rows cũ gặp code mới; migration/rollback |
| HTTP/RPC | Client/server deploy không đồng nhịp, request/response direction |
| Workflow bền vững | Replay logic và side effect ngoài hệ thống |

Bài này chuyên về encoding và schema evolution. Đọc tiếp [queue, pub/sub và durable log](/vi/notes/messaging/queues-pubsub-and-durable-logs/) để hiểu log và retention, [giao nhận và xử lý message](/vi/notes/messaging/message-delivery-ordering-and-processing/) để hiểu checkpoint/retry, và bài [message, command và event](/vi/notes/messaging/messages-commands-events-and-contracts/) để xem trigger thuộc contract thế nào. Chi tiết API thuộc bài versioning; durability và migration thuộc topic database.

## 27. Một checklist review có thể áp dụng trước khi phát event

Trước khi đổi schema hoặc producer logic, hãy hỏi:

- Ai ghi và ai đọc record mới? Consumer offline, relay và tool phân tích nào còn tồn tại?
- Consumer mới có đọc mọi dữ liệu lịch sử không? Consumer cũ có xử lý record mới mà không sai nghĩa không?
- Encoding có giữ field/enum chưa biết qua mọi trung gian, kể cả JSON gateway không?
- Missing, `null`, default, enum lạ, đơn vị và độ chính xác số được hiểu thế nào?
- Replay dùng code và schema nào; side effect có được vô hiệu hóa hoặc định danh lại không?
- Có đổi trigger, đơn vị, thuế, thời điểm hoặc định nghĩa business dù schema không đổi không?
- Data log, archive, backup và consumer copy chứa field cá nhân nào, quyền truy cập và retention ra sao?
- Compatibility tool, contract test và invariant nghiệp vụ đang kiểm tra những câu hỏi riêng nào?

Nếu không thể chỉ ra một câu trả lời hoặc owner cho một mục, hãy xem đó là việc cần giải quyết trước rollout, thay vì giả định công cụ sẽ tự phát hiện.

## 28. Tự kiểm tra: schema tương thích có giữ semantics không?

Không. Schema compatibility chỉ đánh giá quan hệ cấu trúc/encoding theo một policy và cặp writer-reader cụ thể. Nó không chứng minh trigger vẫn đúng, field giữ cùng đơn vị hoặc consumer sẽ tính đúng. `totalAmount` có thể giữ nguyên tên và kiểu trong khi đổi từ trước thuế sang sau thuế; mọi parser vẫn chạy, nhưng báo cáo lịch sử đã bị trộn hai định nghĩa.

Khi đổi ý nghĩa, phải biểu diễn được ranh giới: event/field/version mới hoặc metadata đáng tin cậy, kế hoạch chuyển consumer và replay, cùng cách đối chiếu dữ liệu. Nếu không xác định được record thuộc định nghĩa nào, cần công bố giới hạn và xử lý nhóm mơ hồ riêng. Điều này quan trọng hơn việc tăng số schema version cho đẹp.

## 29. Đọc tiếp và phạm vi nguồn

- *Building Event-Driven Microservices*, Chương 3, PDF tr.57–70: data contract, schema, trigger, compatibility và thiết kế event. Bài [contract event nền tảng](/vi/notes/messaging/messages-commands-events-and-contracts/) đã trình bày đầy đủ phần mở đầu đó.
- *Designing Data-Intensive Applications*, ấn bản 2, Chương 5, PDF tr.185–216: encoding, JSON và binary, Protocol Buffers, Avro, schema evolution và dataflow giữa các phiên bản. Phân tích API tổng quát nằm ở bài [tiến hóa API và versioning](/vi/notes/go/api-evolution-versioning-and-deprecation/); bài này nhấn mạnh hệ quả lên event lịch sử, replay và privacy.
- *Kafka: The Definitive Guide*, ấn bản 2, Chương 1, PDF tr.28: broker xử lý payload như bytes; schema và kho schema dùng chung giúp producer/consumer thống nhất cách diễn giải. Đây là ví dụ về vai trò của contract bên ngoài broker, không phải bảo đảm rằng mọi schema change đều tương thích.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, physical PDF p.191: phần mở đầu event enrichment nêu consumer cần chi tiết đơn hàng ngoài `orderId` và có thể gọi Order Service để truy vấn thêm. Phần so sánh các lựa chọn tiếp tục từ p.192, được kiểm kê riêng trong R0192.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, physical PDF p.192, R0192: Listing 5.2 cho thấy `OrderCreated` được enrich với các dữ liệu consumer thường cần; sách cân đối việc giảm truy vấn với độ ổn định của event class và nguy cơ đáp ứng quá nhiều nhu cầu consumer.
- Chris Richardson, *Microservices Patterns: With Examples in Java*, Chương 5, physical PDF p.208, R0208: Listing 5.15 minh họa `OrderCreatedEvent` cùng `OrderDetails` gồm consumer ID, restaurant ID, line items, tổng tiền và tên nhà hàng. Đây là ví dụ payload của event trong chương, không phải khuyến nghị rằng mọi consumer đều cần toàn bộ các field.
- Tài liệu chính thức được dùng để kiểm tra hành vi format: [Proto3 guide](https://protobuf.dev/programming-guides/proto3/), [Protobuf best practices](https://protobuf.dev/programming-guides/dos-donts/), [Avro specification](https://avro.apache.org/docs/current/specification/) và [JSON Schema 2020-12](https://json-schema.org/specification).

Các ví dụ `OrderPriced`, giá trị tiền, versions và retention ở đây là dữ liệu dạy học giả định. Tên compatibility có thể khác giữa công cụ; hãy kiểm tra quy ước của công cụ và nói rõ writer/reader cụ thể. Bài không coi một encoding hay schema registry là lời bảo đảm về tính đúng đắn nghiệp vụ.

---
title: "Message, command và event: nói đúng ý nghĩa dữ liệu"
category: "Messaging"
tags: ["messaging", "event-driven", "data-contract", "schema", "distributed-systems"]
description: "Phân biệt command, event và envelope; thiết kế data contract có ý nghĩa, tiến hóa schema và giữ consumer an toàn khi nghiệp vụ đổi."
updated: 2026-11-07
translationKey: "messaging/messages-commands-events-and-contracts"
draft: false
---

Một service nhận yêu cầu `PlaceOrder`, lưu đơn rồi phát `OrderPlaced`. Nhìn trên wire, cả hai đều là message có field và kiểu dữ liệu. Nhưng chúng không có cùng ý nghĩa: command yêu cầu một việc có thể xảy ra; event ghi lại việc đã xảy ra. Nếu consumer nhầm hai loại này, nó có thể xem một yêu cầu chưa được chấp nhận như kết quả đã hoàn tất.

Bài này bắt đầu từ ý nghĩa trước khi chọn broker hay encoding. Ta sẽ tách business payload khỏi metadata vận chuyển, định nghĩa event contract bằng cả schema lẫn điều kiện phát, rồi theo một contract từ lúc tạo đến lúc thay đổi. Các ví dụ đơn hàng là dữ liệu giả định để minh họa, không phải một chuẩn bắt buộc.

Nếu cần ôn cách một lời gọi qua mạng khác hàm local, đọc [giao tiếp giữa dịch vụ: HTTP API, RPC và lỗi mạng](/vi/notes/network/api-communication/). Để hiểu vì sao ghi event cùng thay đổi dữ liệu cần ranh giới transaction rõ, xem [ACID và transaction](/vi/notes/database/acid/) cùng [outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/). Bài [thiết kế backend qua ba mức tải](/vi/notes/system-design/backend-design-case-study/) nối các ý này vào một hệ thống hoàn chỉnh.

## 1. Giao tiếp đúng là truyền được cả dữ liệu lẫn ý nghĩa

Một message có thể đến nơi nguyên vẹn mà vẫn bị hiểu sai. Producer nghĩ `created_at` là thời điểm UTC theo ISO 8601; consumer lại đọc nó như giờ địa phương. Producer dùng `status=2` cho “đã thanh toán”; consumer nghĩ đó là “đã gửi hàng”. Byte giống nhau không đảm bảo hai đội đang kể cùng một sự việc.

Trong hệ thống hướng sự kiện, message là phương tiện giao tiếp giữa những thành phần không nhất thiết cùng deploy, cùng ngôn ngữ hay cùng biết nhau. Contract phải giúp consumer hiểu nội dung, lý do nó được tạo và giới hạn của nó mà không dựa vào lời truyền miệng giữa các đội.

## 2. Command yêu cầu; event ghi nhận

**Command** diễn tả ý định muốn một owner thực hiện: `PlaceOrder`, `ReserveStock` hoặc `CancelOrder`. Nó có thể được chấp nhận, từ chối, xử lý sau hoặc thất bại. Tên command thường dùng động từ mệnh lệnh vì người gửi đang yêu cầu một hành động.

**Event** diễn tả một sự thật đã xảy ra: `OrderPlaced`, `StockReserved` hoặc `OrderCancelled`. Producer chỉ nên phát event khi điều kiện nghiệp vụ tương ứng thật sự được thỏa và kết quả đã được ghi nhận theo quy trình của nó. Tên thường ở dạng quá khứ để gợi sự kiện đã xảy ra, nhưng chỉ tên thì chưa đủ: contract phải nói rõ điều kiện phát.

Consumer có thể xử lý một command rồi phát event, nhưng command không biến thành event chỉ vì cả hai được gửi qua cùng broker. Một message tên `OrderPlaced` mà thực chất chỉ có nghĩa “hãy thử đặt đơn” đang dùng ngôn ngữ sự kiện cho một ý định chưa thành hiện thực.

## 3. Payload nghiệp vụ khác envelope vận chuyển

Event thường đi kèm metadata để hạ tầng và consumer xử lý message. Ta tách hai lớp để business meaning không bị trộn với chi tiết broker:

| Phần | Ví dụ | Trả lời câu hỏi |
|---|---|---|
| Business payload | `orderId`, sản phẩm, số lượng, tiền tệ, kết quả | Việc nghiệp vụ nào đã xảy ra và dữ liệu nào có ý nghĩa? |
| Contract/schema | Tên field, kiểu, ý nghĩa, điều kiện phát, quy tắc tiến hóa | Producer và consumer được phép hiểu dữ liệu ra sao? |
| Envelope/metadata | `eventId`, `eventType`, `schemaVersion`, `occurredAt`, `correlationId` | Đây là message nào, theo format nào, thuộc luồng xử lý nào? |
| Transport | Topic/stream, partition key, offset, delivery headers | Hệ thống chuyển và lưu message bằng cách nào? |

Không phải mọi hệ thống đặt cùng field ở cùng lớp. Điều quan trọng là tài liệu hóa chúng nhất quán. `schemaVersion` không thay cho ý nghĩa event; `correlationId` không phải định danh event; topic name cũng không phải toàn bộ business contract.

## 4. Bốn loại định danh không nên nhập làm một

Trong luồng đơn hàng, một số ID trả lời các câu hỏi khác nhau:

- `commandId` nhận diện lần yêu cầu `PlaceOrder`; client retry cùng yêu cầu thì giữ ID này để service tra kết quả cũ.
- `eventId` nhận diện một lần phát sinh fact như `OrderPlaced`; consumer có thể dùng nó để nhận ra delivery lặp.
- `orderId` nhận diện thực thể đơn hàng qua nhiều thay đổi trạng thái.
- `correlationId` nối các message và log thuộc cùng một hành trình xử lý.

Nếu dùng `orderId` làm `eventId`, hai event hợp lệ như `OrderPlaced` và `OrderCancelled` sẽ đụng cùng định danh. Nếu tạo event ID mới cho mỗi lần retry cùng một lần phát, deduplication lại không nhận ra bản gửi lặp. Chọn quy tắc định danh theo sự việc cần phân biệt và ghi rõ khi replay hoặc tái tạo event.

## 5. Data contract gồm cấu trúc và lý do phát

Một event contract có ít nhất hai phần. **Data definition** mô tả field, kiểu, cấu trúc và quy tắc null/required. **Triggering logic** giải thích điều kiện nghiệp vụ nào làm producer tạo event đó.

Ví dụ, `OrderPlaced` có thể được phát sau khi Order Service ghi nhận đơn hợp lệ và xác nhận reservation. Nếu đội đổi điều kiện thành “đã nhận request nhưng chưa biết còn hàng hay không”, schema vẫn y nguyên nhưng câu `OrderPlaced` giờ kể một sự thật khác. Consumer cấp vận chuyển có thể giao hàng quá sớm. Thay đổi trigger logic vì thế cũng là thay đổi contract, dù không thêm hay xóa field.

## 6. Viết ý nghĩa sát cạnh schema

Schema nên nói tại sao event được tạo và mỗi field mang nghĩa gì. Comment ở cấp event mô tả business trigger; comment ở cấp field giải thích đơn vị, timezone, quy tắc null hoặc phạm vi.

Ví dụ, `occurredAt` có phải thời điểm đơn được xác nhận, thời điểm producer phát message hay thời điểm broker nhận nó? `amount` dùng đơn vị tiền nhỏ nhất hay số thập phân? `deliveryDate` là ngày tại múi giờ nào? Nếu consumer phải hỏi đội producer mới trả lời được, contract còn thiếu thông tin.

Giữ kiến thức gần schema giúp người sửa code, sinh tài liệu và người tiêu thụ nhìn thấy cùng một mô tả. Comment không thay test hay compatibility check, nhưng có thể ngăn hai cách diễn giải khác nhau cùng vượt qua kiểm tra kiểu.

## 7. Schema ngầm buộc mỗi consumer tự đoán

Nếu producer gửi map key/value tùy ý mà không có schema được công bố, consumer vẫn sẽ hình thành giả định: field nào xuất hiện, kiểu gì, có thể vắng mặt không và ý nghĩa của từng giá trị. Đó là **implicit schema**. Nó tồn tại trong code, test, wiki hoặc trí nhớ của đội — chỉ là không có một nơi làm hợp đồng có thể kiểm tra.

Khi producer đổi kiểu hoặc quên field, unit test riêng của producer có thể vẫn xanh; lỗi chỉ hiện khi một consumer cụ thể đọc dữ liệu mới. Mỗi consumer có thể tự suy ra một nghĩa khác nhau, làm nhiều báo cáo cùng dùng một stream nhưng kể những kết quả không giống nhau.

Tạo một thư viện chung để mọi consumer đoán cùng một schema cũng không giải quyết gốc rễ: các ngôn ngữ, phiên bản và nhịp phát hành khác nhau khiến thư viện trở thành một dependency phải phối hợp. Dùng schema tường minh và công bố quy tắc đổi thay ngay tại ranh giới.

## 8. Schema tường minh biến giả định thành thứ kiểm tra được

Producer công bố schema cho từng event type; consumer biết field nào có thể đọc và phiên bản nào tương thích. Mỗi message phải cho phép consumer xác định schema cần dùng — bằng ID/version đi cùng message hoặc tra từ một schema registry.

Lưu toàn bộ schema trong mọi message làm message phình ra; registry giảm phần lặp đó bằng cách lưu schema riêng và tra cứu theo định danh. Registry không tự quyết định event đúng nghĩa hay migration an toàn. Tổ chức vẫn cần quyền sở hữu schema, review trigger logic và quy tắc tương thích.

Schema tường minh có thể được mô hình hóa bằng Avro, Thrift, Protobuf hoặc format khác có cơ chế phù hợp. Chọn format chỉ là một phần; contract còn gồm semantics, compatibility policy, tài liệu và cách consumer xử lý dữ liệu không nhận biết.

## 9. Tương thích phải trả lời “schema nào đọc được dữ liệu nào?”

Từ “forward” và “backward” thường bị hiểu lẫn vì người nói có thể nhìn theo phía producer, consumer hoặc chiều thời gian. Bài này dùng đúng định nghĩa theo chương sách: hỏi schema mới/cũ có đọc được dữ liệu được ghi theo schema kia không.

| Quy tắc | Ý nghĩa trong bài này | Tình huống hữu ích |
|---|---|---|
| Forward compatibility | Data ghi bằng schema mới có thể được đọc theo schema cũ | Producer phát trước; consumer cũ vẫn đọc phần nó hiểu |
| Backward compatibility | Data ghi bằng schema cũ có thể được đọc bằng schema mới | Consumer nâng trước hoặc cần đọc lại message lịch sử |
| Full compatibility | Có cả forward lẫn backward | Producer/consumer thay đổi độc lập theo nhiều thứ tự |

Vì một số registry dùng thuật ngữ theo viewpoint khác, khi cấu hình tool hãy kiểm tra định nghĩa cụ thể của nó. Đừng chỉ thấy chữ `BACKWARD` rồi đoán chiều rollout; hãy viết một câu kiểm thử “schema A phải giải mã được data từ schema B”.

## 10. Forward compatibility: consumer cũ đọc data mới

Giả sử producer thêm `discountAmount` vào `OrderPlaced`, còn consumer cũ chỉ biết `orderId`, `total` và `currency`. Nếu schema format và policy cho phép bỏ qua field chưa biết, consumer cũ tiếp tục làm phần việc của nó; consumer cần discount có thể nâng schema và code sau.

Điều này không có nghĩa consumer cũ hiểu field mới hay tính đúng mọi báo cáo mới. Nó chỉ tiếp tục đọc được dữ liệu theo contract. Nếu producer đổi `total` từ tiền trước giảm giá sang tiền sau giảm giá mà giữ cùng tên và kiểu, khả năng parse không bảo vệ ý nghĩa.

## 11. Backward compatibility: schema mới đọc lại data cũ

Giả sử consumer nâng schema để đọc message cũ không có `discountAmount`. Schema mới cần quy tắc cho trường hợp vắng mặt: dùng default, biểu diễn là optional/null khi business meaning cho phép, hoặc từ chối dữ liệu cũ nếu thiếu giá trị khiến quyết định không an toàn.

Backward compatibility hữu ích khi consumer muốn phát hành trước producer, ứng dụng chạy trên thiết bị khách hàng được cập nhật chậm, hoặc consumer phải replay dữ liệu lịch sử. “Có default” không tự làm hợp đồng đúng: `0` có thể mang nghĩa “không giảm giá”, nhưng cũng có thể che mất việc dữ liệu cũ chưa từng ghi nhận discount.

## 12. Full compatibility và cách tiến hóa field

Full compatibility là giao của forward và backward compatibility theo định nghĩa đang dùng. Sách khuyến nghị bắt đầu với yêu cầu mạnh nếu hệ sinh thái cần producer và consumer nâng độc lập; nới lỏng sau thường dễ hơn siết chặt khi đã có consumer phụ thuộc.

Với mỗi field mới, hỏi: consumer cũ bỏ qua được không? Consumer mới đọc message cũ sẽ làm gì? Field required hay optional? Default có đúng về nghiệp vụ không? Với field sắp bỏ, ngừng ghi trước, quan sát consumer, rồi mới xóa khi không còn ai cần.

Mở rộng phạm vi của field cũng có thể phá semantics. Trước đây `status` chỉ có `PAID` và `DECLINED`; thêm `PENDING_REVIEW` có thể làm consumer tưởng mọi giá trị ngoài hai enum đã biết đều là lỗi hoặc đồng nghĩa declined. Schema check cần đi cùng quy tắc cho giá trị mới.

## 13. Code generation giúp kiểu dữ liệu đi cùng schema

Ở phía producer, code generator biến schema thành class/struct theo ngôn ngữ. Business logic tạo object đã có field và kiểu được định nghĩa; compiler, serializer hoặc runtime có thể phát hiện field sai kiểu hay thiếu giá trị bắt buộc trước lúc message rời service.

```text
business result
  → schema-generated object
  → serializer kiểm tra/encode
  → bytes + schema identity
  → event stream
```

Đây là ý chính của Hình 3-1: code sinh từ schema giúp producer không tự dựng một map tùy ý mỗi lần phát event. Nhưng codegen không chứng minh trigger logic đúng, cũng không đảm bảo tất cả producer đang chạy cùng phiên bản schema.

## 14. Consumer giải mã theo schema đã ghi cùng event

Consumer thường giữ schema version riêng phù hợp với code của mình. Nó đọc message, xác định schema mà producer dùng, giải mã theo schema ấy, áp dụng quy tắc evolution rồi chuyển thành kiểu dữ liệu mà consumer đang sử dụng.

```text
event bytes + schema identity
  → deserialize theo schema nguồn
  → áp dụng default/bỏ field không dùng theo policy
  → chuyển sang schema consumer hỗ trợ
  → business logic
```

Hình 3-2 minh họa producer phát v2 trong khi consumer dùng v1. Consumer không nên đoán cấu trúc bằng cách đọc các byte hoặc map theo cảm tính. Nếu registry tạm thời không truy cập được, hành vi cần được quyết định theo cache, retry và khả năng dừng consumer; không được âm thầm diễn giải sai schema.

## 15. Breaking change cần được coi là đổi hợp đồng

Breaking change có thể xuất hiện khi domain thay đổi thật, mô hình ban đầu đặt sai ranh giới, hoặc người thiết kế schema mắc lỗi. Đổi schema chỉ là một nửa; consumer có thể giữ giả định cũ dù vẫn giải mã được message.

Producer nên thông báo sớm, giải thích vì sao business meaning đổi, ai đang tiêu thụ stream, và plan migration có cần mọi bên đồng thuận hay không. Một thay đổi ảnh hưởng entity tồn tại lâu thường khó hơn event ngắn hạn vì nhiều consumer có thể phải đọc lại toàn bộ lịch sử.

Trước khi phát schema mới, kiểm tra cả: producer validation, consumer compatibility, trigger condition, replay behavior, retention, metrics, ownership và đường rollback. Nếu chỉ kiểm tra JSON/Protobuf parse được, ta mới kiểm tra cấu trúc, chưa kiểm tra ý nghĩa.

## 16. Breaking change với entity: producer phải xử lý sự phân kỳ

Entity là dữ liệu đại diện một đối tượng tồn tại lâu, có thể được cập nhật nhiều lần. Khi định nghĩa entity thay đổi không thể mở rộng tương thích, consumer có thể phải sống lâu với hai dạng entity — nhưng việc đó đẩy gánh nặng hiểu và thống nhất nghĩa ra khắp hệ thống.

Producer thường ở vị trí tốt hơn để giải quyết khác biệt vì nó sở hữu business rule và nguồn dữ liệu đã tạo entity. Có thể tái xử lý source data để dựng lại entity cũ theo model mới, rồi ghi phiên bản mới vào stream mới. Giữ entity cũ trong stream cũ để replay kiểm chứng và điều tra; đừng ghi đè lịch sử rồi mất khả năng so sánh.

Chỉ tái tạo khi nguồn gốc, logic chuyển đổi, tính nhất quán và chi phí replay đã được đánh giá. Nếu không thể dựng lại chính xác, giữ hai schema và công bố rõ nghĩa của mỗi phiên bản có thể là lựa chọn thực tế hơn.

## 17. Breaking change với event: tách stream và chuyển consumer

Với event không phải entity, một cách chuyển rõ ràng là tạo stream/event definition mới. Producer ngừng phát event mới lên stream cũ và phát theo contract mới ở stream mới. Thông báo consumer, giúp họ đăng ký stream mới, và cho họ xử lý khác biệt trong business logic.

Khi stream cũ không còn message mới, consumer vẫn có thể đang đọc backlog. Chỉ gỡ đăng ký hoặc xóa stream khi consumer đã bắt kịp và retention policy đã hết phần lịch sử cần giữ. Việc stream cũ “ít traffic” không chứng minh mọi consumer đã chuyển.

Không trộn hai event type không tương thích vào cùng stream chỉ để giảm số topic. Tách stream giúp schema, trigger, owner, quyền truy cập và vòng đời được nói rõ; hạ tầng có thể có lý do khác để multiplex, nhưng phải làm contract logic vẫn không nhập nhằng.

## 18. Chọn encoding không thay cho chọn contract

Avro, Thrift và Protobuf là các ví dụ format có schema tường minh và công cụ sinh kiểu. JSON dễ quan sát bằng mắt, nhưng một chuỗi JSON tự nó không khai báo đầy đủ kiểu, required field hay quy tắc tương thích. Tác giả sách không khuyến nghị JSON cho event contract vì thiếu full-compatibility evolution trong cách dùng ông mô tả.

Điều đó không có nghĩa mọi hệ thống dùng JSON đều vô hợp đồng. Nếu chọn JSON, tổ chức vẫn cần schema, validator, policy tương thích, tài liệu ngữ nghĩa và kiểm tra producer/consumer. Cũng không nên mặc định một format “an toàn”: mỗi công cụ có quy tắc versioning, default, unknown enum và codegen riêng cần hiểu trước khi triển khai.

## 19. Event nên kể sự thật nghiệp vụ đã xảy ra

Event tốt mô tả kết quả của input sau khi business logic được áp dụng — không chỉ báo “có gì đó vừa xảy ra”. Nếu consumer cần biết `OrderPlaced` thật sự chứa bao nhiêu hàng, tổng tiền nào và tiền tệ gì, hãy gửi các dữ liệu liên quan đến chính fact đó thay vì bắt họ query một database khác để đoán.

Event là fact bất biến trong lịch sử: một khi đã phát, không sửa bản ghi cũ để thay câu chuyện. Nếu điều đúng thay đổi sau đó, phát event mới như `OrderCancelled` hoặc `RefundIssued` để biểu diễn sự kiện tiếp theo. “Đầy đủ” ở đây nghĩa đủ để hiểu fact trong business scope đã định, không phải chụp toàn bộ database vào một message.

## 20. Mỗi stream nên có một event definition rõ ràng

Nếu một stream chứa `OrderPlaced`, `PaymentFailed`, `CustomerUpdated` với schema và trigger khác nhau, consumer phải kiểm tra thêm type rồi giữ nhiều nhánh logic và nhiều schema trong cùng nơi. Việc xác thực và tài liệu hóa khó hơn; ranh giới stream không còn nói rõ nó đại diện điều gì.

Thiết kế khuyến nghị của sách là một logical event definition cho mỗi stream. “Stream” ở đây là đơn vị logic event; không nên nhầm nó với mọi chi tiết vật lý của một broker/topic. Hạ tầng có thể gom nơi lưu vì vận hành, nhưng consumer vẫn cần nhận diện, kiểm tra và xử lý từng contract mà không phụ thuộc suy đoán.

Đây là hướng dẫn thiết kế, không phải quy luật không thể bẻ. Nếu bài toán nghiệp vụ có lý do để ghép nhiều loại event, hãy làm rõ loại nào có thể xuất hiện, consumer phân biệt contract và điều kiện phát ra sao, cùng chi phí nào được chấp nhận. Đừng gộp chỉ để giảm số stream.

## 21. Dùng kiểu dữ liệu hẹp nhất có ý nghĩa

Kiểu rõ giúp codegen, compiler và serializer bắt lỗi sớm hơn:

| Tránh | Vì sao dễ lỗi | Nên mô tả |
|---|---|---|
| Số lưu thành string | Consumer phải parse, xử lý chuỗi rỗng/null và lỗi định dạng | Numeric type với range/đơn vị rõ |
| Boolean lưu thành integer | `0` và `1` có vẻ rõ nhưng `2` hoặc `-1` không có nghĩa | Boolean hoặc enum cụ thể |
| Enum giả bằng string tùy ý | Typo và giá trị mới khó được phát hiện | Enum/schema rule cùng chính sách unknown value |
| Timestamp không ghi timezone | Cùng chuỗi có thể bị hiểu như UTC hoặc giờ địa phương | Định dạng, timezone và ý nghĩa thời điểm |

Consumer vẫn phải quyết định gặp enum chưa biết thì dùng fallback có ý nghĩa hay dừng để điều tra. Bỏ qua giá trị mới có thể an toàn với metric không trọng yếu nhưng nguy hiểm nếu nó khiến đơn bị xem là đã thanh toán.

## 22. Event đơn-purpose tránh nhồi nhiều nghiệp vụ vào một type

Một event `ProductEngagement` ban đầu có thể chỉ ghi việc người dùng mở một sản phẩm. Khi business muốn ghi trailer movie và bookmark trang sách, producer có thể thêm `productType`, `actionType`, `watchedPreview` nullable và `pageId` nullable vào cùng schema.

Schema ấy dần thành hợp của nhiều nghiệp vụ: `watchedPreview` chỉ có ý nghĩa với movie; `pageId` chỉ có ý nghĩa khi bookmark sách. Consumer phải biết tổ hợp field nào hợp lệ và bỏ qua dữ liệu không thuộc nhánh của nó. Một field `type` không làm complexity biến mất; nó chuyển các schema rời thành một union lớn hơn.

## 23. Ví dụ ProductEngagement: thay đổi business sẽ phơi ranh giới

Ban đầu, `ProductEngagement` cho event click có thể đủ: `productId`, loại sản phẩm và hành động. Khi có yêu cầu mới, các event mang nghĩa riêng:

```text
MovieClick(movieId, watchedPreview)
BookClick(bookId)
BookBookmark(bookId, pageId)
```

Ta có thêm definition nhưng mỗi schema gần với một business action hơn. Đây không phải kết luận rằng event lúc đầu thiết kế sai; lúc đầu business chưa cần phân biệt sâu. Khi nhu cầu làm event thành nhiều mục đích, owner nên đánh giá lại boundary thay vì thêm field nullable vô hạn.

Tách event cũng không tự động đảm bảo compatibility. Cần quyết định consumer nào chuyển, stream cũ giữ bao lâu và có phải replay lịch sử để tạo event mới không.

## 24. Giữ payload vừa đủ và có quan hệ trực tiếp

Event nhỏ, định nghĩa rõ thường dễ serialize, truyền, lưu và xử lý. Trước khi thêm một field “có thể sẽ cần”, hỏi consumer nào dùng nó, quyết định gì phụ thuộc vào nó và dữ liệu đó có thật sự thuộc event không.

Payload quá lớn đôi khi phản ánh service đang làm quá nhiều hoặc event đang gom nhiều loại sự thật. Tuy vậy, có event đo lường hay artifact thực sự lớn mà không thể tránh. Hãy xác định scope và giới hạn kích thước thay vì để message tùy ý phình ra.

Chọn giữa event chỉ mang ID và event được enrichment bằng dữ liệu cần cho consumer theo câu hỏi consumer phải trả lời. Nếu consumer cần trạng thái hiện tại, ID cho phép nó đọc từ nguồn có thẩm quyền; đổi lại, luồng xử lý phụ thuộc vào API, quyền truy cập và độ sẵn sàng của nguồn đó. Khi replay event cũ, lần đọc có thể trả về trạng thái mới hơn chứ không phải trạng thái tại lúc event được phát. Nếu consumer cần hiểu fact tại thời điểm xảy ra và tự dựng projection, payload giàu dữ liệu giúp giảm lượt đọc và phụ thuộc lúc chạy. Cái giá là dữ liệu bị sao chép, contract lớn hơn và rủi ro lộ hoặc giữ thông tin đã cũ. Hãy chọn theo ý nghĩa cần bảo toàn; ID không tự động là event đầy đủ, còn payload lớn không tự động là snapshot đáng tin cậy.

## 25. Con trỏ tới dữ liệu lớn tạo thêm một nguồn cần giữ đúng

Có thể gửi pointer tới object storage thay vì đưa ảnh hoặc file lớn vào event. Cách này giảm kích thước message, nhưng event giờ phụ thuộc vào dữ liệu ngoài stream: consumer cần quyền đọc, object phải tồn tại, nội dung không bị thay đổi và retention của hai hệ phải khớp.

Nếu pointer trỏ đến object mutable, replay cùng event hôm nay có thể đọc nội dung khác hôm qua. Nếu object đã bị xóa, event immutable vẫn còn nhưng fact không thể khôi phục đầy đủ. Dùng pointer có kiểm soát, ví dụ object bất biến theo version hoặc content hash, và nói rõ ai sở hữu vòng đời.

## 26. Mời consumer tham gia trước khi contract bị đóng băng

Producer biết cách nó tạo dữ liệu; consumer biết quyết định nào nó cần đưa ra. Cùng xem event sample, schema, trigger logic, giá trị null/enum, replay và lỗi có thể làm lộ hiểu nhầm trước khi nhiều service phụ thuộc.

Consumer không có quyền tùy ý biến event thành API theo yêu cầu riêng; producer vẫn phải giữ một domain boundary có nghĩa. Nhưng việc hỏi consumer dự kiến giúp phát hiện field thiếu, payload không cần thiết, event chưa đơn-purpose hoặc timestamp không dùng được. Ghi nhận quyết định và owner sau buổi review để contract không chỉ tồn tại trong meeting.

## 27. Event chỉ báo hiệu thường không phải một fact đủ dùng

Một message như `JobFinished(jobId)` nói công việc kết thúc, nhưng không chứa kết quả. Consumer phải gọi service khác để tìm dữ liệu; khi đó event stream không còn là nguồn sự thật đủ để phát lại hành vi và hai nơi có thể lệch nhau.

Nếu bản chất event chỉ là notification để đánh thức một consumer có quyền đọc kết quả, hãy gọi rõ đó là signal và mô tả nơi lưu kết quả, quyền truy cập, freshness và lỗi lookup. Đừng giả vờ nó là một business event hoàn chỉnh. Với event fact, chứa kết quả cần thiết cho consumer để hiểu điều đã xảy ra.

## 28. Worked example: PlaceOrder dẫn đến OrderPlaced

Giả sử API nhận `PlaceOrder` với `commandId=C-81`, khách hàng `U-9`, một `SKU-RED`, số lượng 1 và `correlationId=T-9`. Command là ý định; lúc này chưa thể khẳng định có đơn hợp lệ hay tồn kho đã được giữ.

```json
{
  "commandId": "C-81",
  "commandType": "PlaceOrder",
  "orderId": "O-81",
  "customerId": "U-9",
  "items": [{ "sku": "SKU-RED", "quantity": 1 }]
}
```

Order owner kiểm tra quy tắc, ghi state cần thiết và phối hợp reservation. Trong ví dụ này, `OrderPlaced` nghĩa là đơn đã được chấp nhận và giữ được hàng; payment vẫn có thể ở trạng thái pending, nên event không đồng nghĩa “đã thanh toán” hay “đã giao”. Chỉ sau khi điều kiện ấy được thỏa, producer mới phát event. Nếu không còn hàng, nó phát event riêng như `OrderRejected` với lý do business đủ rõ; không phát `OrderPlaced` trước rồi hy vọng consumer tự kiểm tra.

```json
{
  "eventId": "E-901",
  "eventType": "OrderPlaced",
  "schemaVersion": 1,
  "occurredAt": "2026-11-02T10:30:00Z",
  "producer": "order-service",
  "correlationId": "T-9",
  "causationId": "C-81",
  "payload": {
    "orderId": "O-81",
    "customerId": "U-9",
    "items": [{ "sku": "SKU-RED", "quantity": 1 }],
    "currency": "VND",
  "totalAmountVnd": 12500000
  }
}
```

`totalAmountVnd` dùng đồng Việt Nam nguyên đơn vị trong ví dụ; contract cần định nghĩa rõ đơn vị và quy tắc làm tròn cho mọi kiểu tiền. `eventId` nhận diện fact; `orderId` nhận diện đơn; `causationId` nối event với command. Khi broker giao lại cùng event, consumer giữ `E-901` để nhận biết delivery lặp; xử lý trùng còn phụ thuộc consumer lưu trạng thái đã xử lý ra sao.

## 29. Cùng schema nhưng đổi điều kiện phát vẫn có thể phá consumer

Ban đầu `OrderPlaced` chỉ phát sau khi inventory reservation thành công. Sau đó producer giữ nguyên schema nhưng đổi trigger: phát ngay khi request được ghi, trước khi kiểm tra tồn kho. Consumer vận chuyển vẫn parse hoàn toàn bình thường, nhưng giờ có thể bắt đầu giao một đơn bị từ chối vài giây sau.

Schema compatibility check không phát hiện được đổi nghĩa này. Cần version hoặc event definition mới nếu semantics đổi; xem xét tên event, contract document, consumer tests và cách migration. Câu trả lời transfer vì thế là **có**: cùng hình dạng dữ liệu không đồng nghĩa cùng fact.

## 30. Checklist trước khi công bố một event

Trước khi thêm consumer, producer và consumer nên trả lời được:

- Event ghi lại fact nào? Điều kiện nghiệp vụ nào làm nó phát ra?
- Ai sở hữu schema, trigger logic và vòng đời stream?
- Field có kiểu, đơn vị, timezone, nullability và comment rõ chưa?
- Event là một purpose? Mỗi stream có một definition dễ hiểu không?
- `eventId`, entity ID, `commandId` và correlation ID phân biệt được chưa?
- Consumer cũ đọc data mới được không? Consumer mới đọc lịch sử cũ được không?
- Nếu cần breaking change, migrate entity hay tạo stream mới? Ai chuyển consumer và khi nào xóa stream cũ?
- Event có đủ dữ liệu để hiểu fact mà không cần query một nguồn khác? Payload có lớn bất thường hoặc chứa pointer mutable không?
- Retry, duplicate, replay và enum/field chưa biết sẽ được xử lý thế nào?

## 31. Ghi nhớ bằng một câu

Command nói “hãy thử làm”; event nói “việc này đã xảy ra”; envelope nói “message này được nhận diện, diễn giải và nối với luồng nào”. Contract đúng phải giữ cả cấu trúc lẫn điều kiện phát, để consumer có thể triển khai theo nghĩa business thay vì đoán từ tên field.

Khi domain đổi, hãy thay contract có chủ đích: công bố schema, chạy compatibility checks, phối hợp consumer, và dùng stream/version mới khi nghĩa cũ không còn đúng. Khi event chỉ là một signal, nói rõ nó chỉ báo hiệu; khi là fact, cung cấp kết quả liên quan. Cách phân biệt này giúp nhiều service hiểu cùng một lịch sử mà vẫn phát hành độc lập.

## 32. Đọc tiếp

- *Building Event-Driven Microservices*, Chương 3, PDF tr. 57–70: data contract, schema tường minh, compatibility, code generation, breaking changes và nguyên tắc thiết kế event.
- *Microservices Patterns*, Chương 5, mục 5.3.3, PDF tr. 191–192: enrichment event bằng dữ liệu để consumer xử lý mà không phải truy vấn service phát.
- Bài kế tiếp trong topic, *Queue, pub/sub và durable log*, giải thích cách broker phân phối, lưu và giao message.
- Bài chuyên sâu về event contract và schema sẽ đào sâu registry cùng quy trình tiến hóa.
- [Outbox và ranh giới xuất bản](/vi/notes/system-design/dual-writes-outbox-and-publication-boundaries/) nối transaction ghi state với việc phát message.

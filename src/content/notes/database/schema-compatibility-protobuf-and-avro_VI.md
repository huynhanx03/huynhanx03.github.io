---
title: "Schema cũ và mới cùng tồn tại thế nào?"
category: "Database"
tags: ["database", "schema-evolution", "protobuf", "avro", "compatibility", "migration"]
description: "Theo dõi một field mới qua rolling upgrade, Protobuf và Avro để hiểu backward/forward compatibility, default, unknown fields và cách đọc dữ liệu cũ lâu năm."
updated: 2026-11-05
translationKey: "database/schema-compatibility-protobuf-and-avro"
---

Một bản ghi ưu đãi ban đầu chỉ có mã khách hàng và mã coupon. Sau này ứng dụng muốn lưu thêm số tiền giảm giá. Ta có thể sửa code và schema trong một lần, nhưng hệ thống đang chạy thường không đổi đồng thời: một số máy đã cập nhật, máy khác còn phiên bản cũ; dữ liệu cũ thì vẫn nằm trong database.

Đây là bài toán **schema evolution** (schema thay đổi theo thời gian). Ta sẽ theo field `discount_cents` qua hai định dạng binary phổ biến là Protocol Buffers và Avro, rồi quay lại câu hỏi quan trọng nhất với database: reader nào sẽ mở bytes do writer nào tạo ra, cả hôm nay lẫn nhiều năm sau?

Trong phần mở đầu, DDIA đối chiếu hai cách hệ thống nhìn schema. Cơ sở dữ liệu quan hệ thường yêu cầu dữ liệu tuân theo schema hiện hành; khi đổi schema, ta dùng migration như `ALTER TABLE`. Cơ sở dữ liệu schema-on-read linh hoạt hơn: nó có thể giữ record cũ và mới với hình dạng khác nhau, rồi để chương trình diễn giải cấu trúc khi đọc. Mỗi cách dời chi phí thay đổi đến một nơi khác: schema-on-write phát hiện sai lệch sớm hơn, còn schema-on-read đòi reader nhận biết nhiều thế hệ dữ liệu.

## Writer và reader có thể thuộc hai phiên bản khác nhau

Trong một bản ghi được encode rồi lưu, **writer** là code và schema dùng để tạo bytes. **Reader** là code và schema dùng để đọc chúng. Writer và reader có thể là hai phiên bản của cùng ứng dụng ở hai thời điểm khác nhau, hoặc hai tiến trình đang cùng truy cập database.

Ta phân biệt hai hướng tương thích:

| Hướng | Ai ghi? Ai đọc? | Câu hỏi cần trả lời |
| --- | --- | --- |
| **Backward compatibility** | Writer cũ → reader mới | Code mới có đọc được dữ liệu cũ không? |
| **Forward compatibility** | Writer mới → reader cũ | Code cũ có đọc được dữ liệu mới không? |

Tên có thể gây nhầm. Hãy nhớ hướng “tương lai của code”: code mới đọc dữ liệu cũ là backward; code cũ đọc dữ liệu mới là forward. Một database thường cần cả hai trong lúc rolling upgrade. Sau khi deploy xong, dữ liệu còn có thể cũ hơn tất cả code đang chạy: database không tự quên cách một record đã được ghi năm trước.

Tương thích không chỉ có nghĩa “parser không báo lỗi”. Một record có thể parse được nhưng mất field, đổi giá trị mặc định, cắt cụt số hoặc khiến code hiểu sai trạng thái nghiệp vụ. Vì vậy hãy xét riêng khả năng đọc, ý nghĩa sau khi đọc và việc encode lại có giữ nguyên thông tin hay không.

## Protobuf: field number định danh giá trị trên binary wire

Trong Protocol Buffers, schema khai báo field name, type và một **field number**:

```proto
syntax = "proto3";

message Promotion {
  string customer_id = 1;
  string coupon_code = 2;
  optional int32 discount_cents = 3;
}
```

Trên binary wire, record không lặp lại các tên `customer_id` và `coupon_code`. Mỗi giá trị được gắn tag gồm số field cùng thông tin wire type để decoder biết cách đọc hoặc bỏ qua value. Tag được tính bằng `(field_number << 3) | wire_type`: ba bit cuối ghi wire type, phần còn lại là field number. Ví dụ, `discount_cents = 3` có kiểu `int32`, nên wire type là VARINT (`0`); tag là `24`, tức byte `0x18`. Giá trị `250` được encode thành varint `FA 01`, nên cặp tag–value bắt đầu bằng `18 FA 01`. Reader tách tag, nhận ra field 3 là số nguyên varint, rồi đọc các nhóm 7 bit của payload cho tới byte không bật continuation bit.

Varint tiết kiệm byte cho số nguyên dương nhỏ: mỗi byte mang bảy bit giá trị, còn bit cao cho biết có byte tiếp theo hay không. Ví dụ trên cần hai byte vì `250` vượt quá 127; field number nhỏ cũng làm tag ngắn hơn, nên các số `1`–`15` thường dùng một byte cho tag. Đừng áp dụng ví dụ dương này cho mọi kiểu số: `int32` âm có thể tốn 10 byte do sign extension, còn `sint32` dùng ZigZag để mã hóa số âm gọn hơn.

Field chuỗi cũng cho thấy vai trò của wire type: `customer_id = 1` dùng LEN (`2`), vì vậy tag là `10`, byte `0x0A`; sau tag là độ dài dạng varint rồi tới UTF-8 bytes. Decoder không cần biết field tên gì để tìm điểm kết thúc và bỏ qua payload lạ. Field `repeated` biểu diễn nhiều giá trị của cùng field. Chúng có thể xuất hiện nhiều lần với cùng tag; các scalar số còn có thể được pack thành một payload length-delimited để tránh lặp tag cho từng phần tử. Vì vậy, muốn đọc byte chính xác cần biết type và encoding của field, không chỉ biết số lượng giá trị.

Figure 5-3 mã hóa record Person trong sách bằng Protobuf thành **33 byte**. Mỗi field bỏ tên như `userName` và mang tag nhỏ thay vào đó; tag cho biết field number cùng wire type. Đây là kích thước payload của đúng ví dụ ấy, chưa tính schema được lưu hoặc chuyển riêng. So sánh đầy đủ với JSON và MessagePack được ghi ở bài về encoding; con số này giúp thấy schema-based format có thể tiết kiệm tên field, chứ không chứng minh Protobuf luôn nhỏ nhất.

### Vì sao tên giống nhau chưa đủ?

Giả sử code mới đổi tên `coupon_code` thành `promo_code` nhưng giữ field number `2` và cùng kiểu. Với binary wire, dữ liệu vẫn được nhận diện bởi tag `2`; đổi tên không đổi tag. Ngược lại, nếu giữ nguyên tên nhưng đổi số field từ `2` sang `8`, reader binary coi đó là field khác. Tên trong source code không phải identity của trường trên wire.

Field number đã dùng phải được giữ nguyên suốt vòng đời field. Khi bỏ field, không tái sử dụng số đó cho một ý nghĩa khác; hãy reserve số đã bỏ trong schema. Tên field cũng nên được reserve nếu còn dùng ProtoJSON hoặc TextFormat, vì các biểu diễn dạng tên có quy tắc khác binary wire. Do đó, không kết luận “đổi tên an toàn” nếu dữ liệu có thể đi qua nhiều encoding.

### Thêm field và giữ unknown field

Giả sử schema v1 chỉ có hai field đầu. Schema v2 thêm `discount_cents = 3`. Reader mới có thể parse bản ghi cũ: field 3 không xuất hiện, nên reader nhận giá trị mặc định hoặc trạng thái absent theo quy tắc presence. Đây là hướng backward. Trong ví dụ Person của sách, field chuỗi bị thiếu đọc thành chuỗi rỗng, còn field số bị thiếu đọc thành `0`; nếu ứng dụng cần phân biệt “chưa gửi” với “được đặt bằng giá trị mặc định”, schema/API phải theo dõi presence tường minh.

Reader cũ gặp record v2 sẽ thấy tag `3` mà schema cũ không biết. Trong binary Protobuf, parser có thể nhận diện wire type và giữ phần bytes chưa biết dưới dạng **unknown field**. Runtime proto3 hiện hành giữ unknown fields khi parse rồi serialize lại cùng binary message. Nhờ vậy, một tiến trình cũ có thể chuyển tiếp record mà không hiểu field mới.

Nhưng việc giữ này có điều kiện. Nếu code dựng một object nghiệp vụ mới bằng cách chép từng field đã biết, serialize sang JSON rồi quay lại, hoặc đổi qua một model không giữ unknown fields, `discount_cents` có thể mất. “Parser bỏ qua field lạ” chỉ nói code không dùng nó; chưa đủ chứng minh round trip sẽ bảo toàn field đó. Nếu field mới quan trọng, hãy kiểm tra đúng chuỗi chuyển đổi mà ứng dụng thực sự chạy.

Figure 5-1 trong sách minh họa bằng field `photoURL`: bản ghi mới có field này, nhưng class của chương trình cũ chưa biết đến nó. Chương trình cũ đọc bản ghi vào object của mình rồi ghi object ra lại; vì object không có `photoURL`, field biến mất. Ví dụ `discount_cents` phía trên là cùng một lỗi dưới dạng dễ theo dõi từng bước: đọc thành công không đồng nghĩa giữ nguyên dữ liệu khi ghi lại.

### Theo dõi cùng record qua round trip

Giả sử v1 chưa có field 3, còn v2 đã thêm field đó:

| Bước | Giá trị nhìn thấy | Điều xảy ra với field 3 |
| --- | --- | --- |
| Writer v1 ghi | `customer_id=C17`, `coupon_code=SPRING` | Không có tag 3 trong bytes. |
| Reader v2 mở record cũ | Coupon `SPRING`; `discount_cents` absent | Với `optional`, presence là false; getter có thể trả giá trị mặc định `0`. |
| Writer v2 ghi record mới | `discount_cents=250` | Binary record có tag 3 và giá trị 250. |
| Reader v1 đọc binary | Chỉ diễn giải field 1 và 2 | Tag 3 là unknown; runtime binary có thể giữ lại bytes đó. |
| Code v1 dựng object khác rồi ghi lại | Chỉ các field mà object cũ biết | Tag 3 có thể bị bỏ, dù parser ban đầu không báo lỗi. |

Đây là lý do phải thử cả **đường đọc** lẫn **đường ghi lại**. Nếu chỉ kiểm tra “code cũ không crash khi đọc”, ta chưa biết field ưu đãi có sống sót sau một lần cập nhật record hay không.

### Default và presence không phải lúc nào cũng giống nhau

Trong proto3, field số kiểu scalar không có `optional` dùng **implicit presence**: giá trị `0` có thể có nghĩa “được đặt là 0” hoặc “không được gửi”. API tạo code không phân biệt hai trường hợp này qua giá trị getter thông thường. Với `optional`, API theo dõi field đã được đặt hay chưa; getter vẫn có thể trả `0` khi absent, nhưng hàm kiểm tra presence cho biết khác biệt. Các message field vốn đã có presence; repeated field và map không phân biệt “vắng” với “rỗng” theo cùng cách.

Vì vậy, nếu `discount_cents = 0` có ý nghĩa khác với “chưa biết mức giảm”, schema phải biểu diễn presence rõ. Tài liệu Protobuf hiện khuyến nghị dùng `optional` cho scalar proto3 khi không có lý do cụ thể để chọn implicit presence. Đây là quy tắc của Protobuf API/wire mapping, không phải thuộc tính chung của mọi binary format.

### Parse được vẫn có thể mất dữ liệu

Một thay đổi kiểu có thể giữ wire encoding tương thích trong vài trường hợp mà vẫn không an toàn về giá trị. Ví dụ đổi `int32` sang `int64`: reader cũ có thể đọc bytes nhưng nếu writer mới gửi số lớn hơn miền `int32`, reader cũ có thể cắt mất các bit cao. Tương thích ở lớp byte không tự bảo đảm tương thích ngữ nghĩa.

Có thể triển khai thay đổi như vậy theo giai đoạn nếu kiểm soát được toàn bộ reader và writer: cập nhật các reader trước, vẫn chỉ ghi giá trị nằm trong miền cũ cho tới khi không còn reader cũ, rồi mới phát giá trị lớn hơn. Nếu không kiểm soát được mọi consumer hoặc dữ liệu lưu trữ lâu, cách này rủi ro hơn. Tài liệu Protobuf phân biệt wire-safe với wire-compatible nhưng có thể mất dữ liệu; nên kiểm tra danh sách thay đổi cho đúng phiên bản, syntax và encoding đang dùng.

## Avro: reader cần biết schema mà writer đã dùng

Avro chọn cách khác. Binary record thường là các giá trị nối tiếp nhau theo thứ tự field trong schema, không kèm tên field hay đủ thông tin type để tự giải mã. Reader cần **writer schema**—schema chính xác đã dùng khi ghi—để chia bytes đúng. Sau đó nó có thể áp dụng **reader schema** để đưa dữ liệu vào cấu trúc mà code mới mong đợi.

Avro có thể viết schema bằng Avro IDL để con người soạn, hoặc bằng biểu diễn JSON thuận tiện cho công cụ. Schema mô tả record, field, kiểu và cấu trúc như union hay array; nó không phải bộ luật validation tổng quát như JSON Schema. Ví dụ, khai báo một field là `long` chưa tự nói giá trị phải nằm trong khoảng nghiệp vụ nào—code vẫn cần kiểm tra điều kiện đó.

Figure 5-5 làm rõ hai schema có vai trò khác nhau:

| Định dạng | Khi encode | Khi decode |
| --- | --- | --- |
| Protobuf | Writer dùng schema để ghi từng giá trị cùng field tag và wire type. | Reader dùng schema của mình; tag giúp nhận diện và bỏ qua field chưa biết. |
| Avro | Writer ghi các giá trị theo thứ tự của writer schema, không lặp tên và đủ type cho từng field. | Decoder cần đúng writer schema để chia bytes; nếu cấu trúc ứng dụng khác, reader schema giúp hòa giải field và kiểu. |

Vì vậy, một payload Avro không tự mô tả được các bytes nếu thiếu writer schema. Trong Protobuf, tag trên từng field cho phép decoder nhận biết giá trị lạ mà không cần biết toàn bộ schema writer.

Figure 5-4 giúp thấy writer schema được dùng thế nào ở mức byte: chuỗi bắt đầu bằng độ dài rồi tới UTF-8; union ghi nhánh đang chọn trước value; array ghi số phần tử trong block, các value theo sau và marker kết thúc block. Những byte đó không mang tên `userName` hay `interests`. Decoder đi theo đúng thứ tự field và kiểu trong writer schema; dùng nhầm schema có thể làm lệch cách chia bytes ngay từ field đầu.

Ví dụ schema v1:

```json
{
  "type": "record",
  "name": "Promotion",
  "fields": [
    {"name": "customerId", "type": "string"},
    {"name": "couponCode", "type": ["null", "string"], "default": null}
  ]
}
```

Schema v2 thêm field có giá trị mặc định:

```json
{"name": "discountCents", "type": ["null", "int"], "default": null}
```

#### Kích thước của cùng một record

Các hình trong chương mã hóa cùng record Person (tên Martin, số 1337 và hai sở thích) bằng nhiều format. Khi chỉ so độ dài payload của ví dụ đó, kết quả là:

| Biểu diễn trong sách | Kích thước payload |
| --- | ---: |
| JSON, đã bỏ khoảng trắng thừa | 81 byte |
| MessagePack | 66 byte |
| Protobuf | 33 byte |
| Avro | 32 byte |

Avro ngắn hơn Protobuf một byte trong ví dụ, nhưng điều đó không quyết định format nào tốt hơn. MessagePack còn mang tên field; Protobuf mang tag; Avro dựa vào schema và thứ tự field. Các số này không bao gồm schema catalog, header/container hay chi phí quản lý và tra cứu schema khi hệ thống lưu hoặc gửi dữ liệu. Đây là một ví dụ trong sách, không phải benchmark cho mọi record.

Khi reader dùng schema v2 đọc record do writer v1 tạo, writer không có `discountCents`; Avro dùng default `null` trong **reader schema** để lấp field thiếu. Khi reader v1 đọc record do writer v2 tạo, field mới của writer không có trong reader schema nên bị bỏ qua ở kết quả được dựng. Đây là một cách thêm field để hỗ trợ cả đọc dữ liệu cũ bằng code mới và đọc dữ liệu mới bằng code cũ.

### Schema resolution ghép field bằng tên

Avro so sánh writer schema với reader schema. Thứ tự khai báo field có thể khác nhau; các field trùng tên được ghép và xử lý theo type. Field có trong writer nhưng không có trong reader có thể bị reader bỏ qua. Field mà reader cần nhưng writer không ghi chỉ đọc được nếu reader schema có default; nếu không, resolution báo lỗi.

Figure 5-6 minh họa `userName` và `interests` được ghép dù nằm ở vị trí khác nhau; `photoURL` chỉ có ở writer nên reader có thể bỏ qua, còn `userID` chỉ có ở reader nên cần default nếu writer không ghi nó. Hình còn đặt `favoriteNumber` là `long` ở writer và `int` ở reader. Đó là chuyển kiểu hẹp, không phải phép promotion được Avro bảo đảm; đừng hiểu hình minh họa việc ghép field là cam kết mọi cặp type đều đọc được. Avro cho phép một số hướng promotion như `int` sang `long`, còn chuyển ngược có thể báo lỗi hoặc làm mất giá trị.

Tên có ý nghĩa ở bước ghép này. Nếu đổi `couponCode` thành `promoCode`, reader mới không tự biết đó là cùng field chỉ vì type giống nhau hay vị trí không đổi. Có thể khai báo alias cho tên cũ; đặc tả Avro 1.12 cho phép implementation dùng alias để ánh xạ writer sang reader, nên phải xác nhận thư viện đang dùng thực sự hỗ trợ đường đổi tên đó. Alias trong reader mới có thể giúp nó đọc record do writer cũ tạo—hướng backward. Nhưng reader cũ không tự nhận ra tên mới do writer mới ghi, nên đổi tên một mình không bảo đảm forward compatibility.

Type cũng phải tương thích. Một số phép nâng kiểu được hỗ trợ, chẳng hạn Avro `int` lên `long` hoặc `float` lên `double`; những thay đổi khác có thể lỗi hoặc mất giá trị. Hãy dựa vào quy tắc resolution cụ thể, không chỉ so tên field.

### Vì sao Avro không gán số field?

Trong Avro, tên field trong schema là đủ để ghép writer với reader; không cần một người quản trị gán tag number cho từng cột. Điều này tiện khi sinh schema từ bảng relational để xuất dữ liệu: mỗi cột có thể thành một field, và schema mới được tạo lại khi danh sách cột đổi. Với Protobuf, mỗi field cần số ổn định; một schema generator phải nhớ số đã dùng và không tái sử dụng số cũ. Đây là trade-off về cách quản lý schema, không phải bằng chứng rằng một format luôn tốt hơn.

### Default, null và field optional

Trong Avro, tên hướng tương thích được xác định theo phiên bản schema: writer dùng schema mới hơn reader là **forward compatibility**; writer dùng schema cũ hơn reader là **backward compatibility**. Đây vẫn là cùng câu hỏi writer–reader, nhưng cần nhìn đúng phía nào mang schema mới.

Default chủ yếu dùng khi **đọc**: writer schema không có field mà reader schema yêu cầu, nên reader lấy default. Default không khiến writer được tự ý bỏ field khi encode. Nếu field có thể null, schema cần union gồm `null` và type của giá trị; muốn default là null thì `null` phải là nhánh đầu tiên theo quy tắc Avro. Điều này làm “optional” hiện rõ trong schema, nhưng semantics vẫn khác với một field bị bỏ trong JSON hoặc SQL `NULL` nếu ứng dụng ánh xạ không nhất quán.

Quy tắc rõ nhất là xét field mà reader cần nhưng writer không cung cấp: reader schema phải có default. Khi thêm field, reader mới dùng default để đọc record cũ chưa có field đó; thiếu default thì backward compatibility hỏng. Khi bỏ field khỏi schema của writer mới, reader cũ vẫn có thể cần field ấy; nếu reader schema cũ không khai báo default, forward compatibility hỏng. Cho field nhận `null` không tự tạo default. Thêm một nhánh vào union cũng có hướng tương tự: reader mới có thể đọc dữ liệu từ writer cũ, nhưng reader cũ chưa chắc hiểu giá trị thuộc nhánh mới.

## Cùng một thay đổi qua hai định dạng

| Thay đổi | Protobuf binary | Avro |
| --- | --- | --- |
| Thêm `discount_cents` | Gán field number mới. Reader mới đọc dữ liệu cũ bằng default/presence; reader cũ gặp tag chưa biết. | Reader mới cần default nếu writer cũ chưa ghi field; reader cũ có thể bỏ field thừa do writer mới ghi. |
| Đổi tên field | Wire binary vẫn dùng field number; source API đổi tên. ProtoJSON/TextFormat có thể phụ thuộc tên. | Resolution ghép theo tên; cần alias tương thích nếu đổi tên, và kiểm tra hỗ trợ alias của implementation. |
| Đổi field number hoặc thứ tự | Đổi field number làm binary wire identity thay đổi; thứ tự field khai báo không phải identity. | Field number không tồn tại; reader ghép theo tên nên thứ tự có thể khác. |
| Bỏ field | Xóa định nghĩa nhưng reserve số; reserve tên nếu còn dùng ProtoJSON/TextFormat. | Reader vẫn cần field? Nếu writer không còn ghi nó, reader schema cũ phải có default nếu không muốn lỗi. |
| Đổi kiểu | Một số đổi có thể parse được nhưng cắt cụt hoặc đổi semantics; cập nhật có kiểm soát. | Reader/writer schema resolution cho phép một số promotion; các trường hợp khác có thể không khớp. |

Điều này giải thích vì sao không thể dùng một câu như “giữ tên field là tương thích”. Protobuf binary nhận diện theo số và wire type; Avro cần writer schema rồi ghép field theo tên và type. JSON representation, API đã sinh code, database migration và semantics nghiệp vụ còn tạo thêm điều kiện riêng.

## Database giữ nhiều thế hệ schema ra sao?

### Lưu đủ thông tin để giải mã record cũ

Một file Avro có thể chứa nhiều record dùng chung schema; container file lưu writer schema một lần ở header. Database thì có thể ghi từng record vào các thời điểm khác nhau, mỗi record đã encode theo schema khác. Một cách làm là lưu `schema_id` hoặc `schema_version` kèm payload, rồi tra một catalog schema bất biến theo ID. Đừng chỉ lưu “schema mới nhất”: record năm năm trước vẫn cần đúng writer schema của nó để decode.

Với Protobuf, tag giúp nhận dạng và bỏ qua field chưa biết, nhưng reader vẫn cần định nghĩa message phù hợp để gán nghĩa cho field đã biết. Nếu schema cũ bị xóa, việc giải thích field cũ, chuyển sang model mới hoặc kiểm tra lịch sử vẫn có thể thất bại. Schema catalog đồng thời là tài liệu về dữ liệu đã lưu và đầu vào cho kiểm tra tương thích trước khi deploy.

Schema cũng cho phép công cụ sinh kiểu dữ liệu cho ngôn ngữ static và bắt một số lỗi ở compile time. Schema Protobuf mô tả field và type, nhưng không thay thế quy tắc nghiệp vụ tùy ý: `discount_cents` có thể đúng kiểu số mà vẫn âm hoặc không khớp chính sách coupon. Ứng dụng vẫn phải kiểm tra các điều kiện ấy. Đặc tả Protobuf/Avro thường gọn hơn schema validation tổng quát của JSON/XML; cùng một schema có thể được dùng bởi nhiều ngôn ngữ. Số schema đang tồn tại vẫn nên được giữ ở mức có thể vận hành được: mỗi phiên bản đồng thời làm tăng số cặp writer/reader cần kiểm tra.

### Deploy code nhanh hơn migrate dữ liệu

Trong rolling upgrade, old writer, new writer, old reader và new reader có thể cùng tồn tại. Mỗi lần đọc/ghi database là một lần writer gửi dữ liệu cho reader hiện tại hoặc cho chính phiên bản tương lai. Vì vậy, chỉ xác nhận “new code đọc old data” là chưa đủ; hãy tìm những tiến trình cũ còn đọc record mới và xem chúng có ghi lại record không.

Thực tế cũng có nhiều thế hệ record trong cùng một database: record vừa tạo và record chưa từng được cập nhật suốt nhiều năm. Thay toàn bộ code trong vài phút không có nghĩa dữ liệu đã được chuyển theo. Việc rewrite hàng triệu record có thể đắt, nên hệ thống thường trì hoãn hoặc chạy migration nền. Một LSM tree có thể gặp lại record trong compaction và ghi nó theo format mới; nhiều relational database có thể thêm cột đơn giản với default null mà không cần rewrite ngay. Khi đọc row cũ, engine có thể trả `NULL` cho cột chưa từng được encode, làm row xuất hiện như thể nó dùng schema mới trong khi bytes trên đĩa vẫn theo dạng cũ. Hành vi cụ thể tùy engine, phiên bản và kiểu thay đổi.

Nếu đổi một thuộc tính đơn từ một giá trị thành danh sách, hoặc chuyển dữ liệu sang bảng khác, thường phải backfill và sửa code ở tầng ứng dụng. Đó là migration dữ liệu, không chỉ là sửa file schema. Khi tạo backup/archive, bản copy bất biến có thể được encode lại theo schema hiện tại để snapshot thống nhất. Avro Object Container File có thể lưu writer schema một lần trong header; nếu bản dump phục vụ phân tích, một định dạng cột như Parquet có thể phù hợp hơn. Bản sao thống nhất dễ đọc lại hơn nhưng cần encode lại dữ liệu; record live vẫn có thể mang nhiều thế hệ schema.

## Một trình tự thay đổi có thể kiểm soát

Với field ưu đãi mới, có thể dùng trình tự sau:

1. **Mở rộng reader trước.** Schema mới đọc được record cũ: field có default/presence rõ; code vẫn hoạt động khi chưa có số giảm.
2. **Deploy reader tương thích.** Chờ tới khi các tiến trình cũ không còn đọc/ghi các record có thể chứa field mới, hoặc chứng minh đường round trip của chúng giữ field lạ.
3. **Bắt đầu ghi field mới.** Chỉ ghi khi mọi reader còn hoạt động hiểu field hoặc bảo toàn được nó. Với Protobuf, kiểm tra unknown-field preservation trong đúng binary path; với Avro, kiểm tra reader/writer schema resolution.
4. **Backfill khi sản phẩm cần dữ liệu cũ.** Nếu không backfill, code phải xử lý cả record có field và record không có field trong một khoảng thời gian có thể dài.
5. **Ngừng phụ thuộc field cũ rồi mới bỏ.** Xóa field là bước sau cùng: reserve số trong Protobuf và reserve name nếu dùng ProtoJSON/TextFormat; giữ schema/default cần thiết trong Avro; giữ lại catalog để giải mã record cũ.

Thứ tự này không phải công thức bắt buộc cho mọi engine. Điều kiện đúng phụ thuộc liệu old reader có ghi lại record không, binary hay JSON được dùng ở giữa, default có nghĩa gì và thời gian record tồn tại. Hãy vẽ ma trận writer/reader và thử các đường đi trước khi bật writer mới.

## Tự kiểm tra

1. **Backward compatibility nghĩa là gì?** Code mới đọc được dữ liệu do code cũ ghi. Với database, ví dụ là reader mới mở record chưa có `discount_cents`.
2. **Forward compatibility nghĩa là gì?** Code cũ đọc được dữ liệu do code mới ghi. Nó không đảm bảo code cũ hiểu field mới, cũng không đảm bảo ghi lại record sẽ giữ field ấy.
3. **Trong Protobuf, vì sao không đổi field number khi đổi tên?** Binary wire dùng number làm tag; giữ tag giữ identity của field. Nếu xóa, reserve number để một field tương lai không bị đọc nhầm thành dữ liệu cũ.
4. **Nếu proto3 scalar không có `optional`, có phân biệt absent với giá trị 0 không?** Generated API thường không theo dõi presence cho scalar implicit; cần `optional` khi ứng dụng phải phân biệt hai trạng thái.
5. **Avro cần writer schema để làm gì?** Binary không mang đủ tên/type để tự chia record. Writer schema chỉ cách decode bytes; reader schema sau đó hòa giải với cấu trúc mà code mong đợi.
6. **Default của Avro được dùng lúc nào?** Khi reader cần một field mà writer schema không có. Default không có nghĩa writer luôn được phép bỏ field đó khi encode.
7. **Vì sao một schema registry chỉ giữ phiên bản mới nhất là không đủ?** Payload cũ có thể đã được ghi bằng schema khác. Nếu mất schema writer gốc, reader không còn biết cách giải mã chính xác.
8. **Trước khi xóa field đang lưu trong database, cần hỏi gì?** Có reader cũ nào còn cần nó không, record cũ có thể được đọc lại không, default/resolution nào áp dụng, field number đã reserve chưa, và payload/schema catalog có được giữ đủ lâu không?

## Từ encoding đến schema evolution

Schema evolution thành công khi writer và mọi reader còn sống thống nhất được cách diễn giải record, kể cả record cũ và record đi qua trung gian không biết field mới. Khả năng parse là điểm bắt đầu; giữ đúng giá trị, presence và ý nghĩa sau round trip mới là điều cần chứng minh.

Tổng kết chương 5 đặt vấn đề này trong vòng đời dữ liệu: format ảnh hưởng cả hiệu quả lưu trữ lẫn khả năng thay đổi hệ thống. Với database, tiến trình ghi encode dữ liệu và tiến trình đọc decode nó; trong lúc nâng cấp dần, cần giữ được cả hai hướng tương thích. Đó là lý do phải lưu đủ cách diễn giải record cũ, thay vì nghĩ rằng deploy xong phiên bản mới thì dữ liệu cũng đã đổi theo.

### Nguồn và phạm vi

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 5, PDF trang 185–186, 193–204 và 216: coexistence của code/schema cũ mới, Protobuf tags, Avro writer/reader schemas, schema lookup, dữ liệu lâu năm, dataflow qua database và phần tổng kết compatibility. Các mục REST/RPC/workflow/event-driven nằm ngoài phạm vi bài này.
- [Protocol Buffers: proto3 language guide](https://protobuf.dev/programming-guides/proto3/), [wire encoding](https://protobuf.dev/programming-guides/encoding/) và [field presence](https://protobuf.dev/programming-guides/field_presence/): field number/tag, varint, default/presence, unknown fields, thay đổi wire-safe và giữ dữ liệu qua round trip.
- [Apache Avro 1.12.0 specification](https://avro.apache.org/docs/1.12.0/specification/): writer/reader schema, schema resolution, defaults, aliases và type promotion.


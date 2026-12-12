---
title: "Dữ liệu trong RAM trở thành bytes như thế nào?"
category: "Database"
tags: ["database", "encoding", "serialization", "binary-format", "json", "data-format"]
description: "Từ object trong bộ nhớ đến bytes trên đĩa hoặc đường truyền: hiểu độ dài, kiểu, endianness, JSON, CSV, binary format và những chỗ dữ liệu dễ mất nghĩa."
updated: 2026-11-05
translationKey: "database/data-encoding-and-binary-formats"
---

Ứng dụng có thể nhìn thấy một khách hàng như một object gồm mã số, tên, số tiền và trạng thái ưu đãi. Database thì cần biến thông tin ấy thành một chuỗi byte có quy tắc: ghi xuống đĩa, đưa qua mạng, rồi đọc lại mà không đoán sai đâu là tên, đâu là số tiền.

Ta sẽ theo cùng một bản ghi qua RAM, JSON, CSV và một định dạng nhị phân. Mục tiêu không phải chọn một định dạng “tốt nhất”, mà hiểu mỗi định dạng giữ được điều gì, cần hợp đồng nào để giải mã, và có thể làm mất precision hoặc ý nghĩa ở đâu.

## Object trong RAM chưa phải là một chuỗi byte

Trong chương trình, một giá trị có thể gồm nhiều object liên kết bằng con trỏ, vùng nhớ được cấp phát riêng, kiểu do ngôn ngữ quy định và metadata nội bộ của runtime. Con trỏ như “địa chỉ 0x…” chỉ có nghĩa trong không gian địa chỉ của tiến trình hiện tại. Gửi nguyên địa chỉ đó sang máy khác không gửi được object mà nó đang trỏ tới.

**Encoding** (mã hóa/biểu diễn) là quy tắc chuyển giá trị thành bytes. **Decoding** (giải mã) đọc bytes theo quy tắc tương ứng để dựng lại giá trị. Ta cũng thường gọi hai bước này là serialize và deserialize, marshal và unmarshal. Trong ngữ cảnh transaction, “serializability” lại nói về kết quả giao dịch tương đương một thứ tự chạy tuần tự; đó là nghĩa khác của từ serialization.

```text
object trong RAM
  customer_id: 9007199254740993
  amount:      19.99 USD
  name:        "An"
  discount:    chưa biết
        │ encoding theo một format và schema
        ▼
bytes:  [header][customer id][amount][độ dài + tên][trạng thái discount]
        │ lưu hoặc truyền
        ▼
bytes được đọc lại theo cùng hợp đồng
        │ decoding
        ▼
object mà chương trình nhận được
```

Mũi tên chỉ đúng khi bên đọc hiểu cấu trúc bytes. Nếu bên ghi dùng một quy tắc, bên đọc dùng quy tắc khác, bytes vẫn tồn tại nhưng ý nghĩa có thể sai hoàn toàn. Vì vậy một định dạng cần nói đủ: trường nào có mặt, thứ tự hoặc mã trường, kiểu dữ liệu, cách tìm ranh giới, cách biểu diễn giá trị thiếu và phiên bản quy tắc.

## Một trường biến độ dài cần ranh giới

Nếu mỗi trường có kích thước cố định và thứ tự cố định, bộ giải mã có thể tính vị trí bằng offset. Nhưng tên, địa chỉ, mảng và BLOB thường có độ dài thay đổi. Sau khi đọc bytes của tên, làm sao biết byte kế tiếp bắt đầu trường nào?

Một cách là đặt **độ dài trước dữ liệu**. Chẳng hạn `02 41 6E` có thể được định nghĩa là: một byte độ dài `02`, tiếp theo hai byte UTF-8 `41 6E` biểu diễn chữ “An”. Ví dụ này chỉ minh họa quy tắc; một format thật phải quy định kích thước và endianness của phần độ dài, cũng như giới hạn tối đa.

Với chuỗi có dấu, độ dài theo **byte** có thể khác độ dài theo ký tự. Chẳng hạn một ký tự tiếng Việt có thể chiếm nhiều byte trong UTF-8. Nếu bên ghi đếm ký tự nhưng bên đọc cắt theo byte, phần sau có thể bị lệch hoặc chuỗi hỏng.

Một format có thể thay độ dài trước bằng dấu phân cách, ký tự kết thúc, hoặc cặp offset–length. Dấu phân cách phải được escape nếu nó xuất hiện trong dữ liệu. Chuỗi kết thúc bằng byte 0 không phù hợp nếu nội dung có thể chứa byte đó. Cặp offset–length giúp nhảy thẳng đến trường biến độ dài, đổi lại cần lưu và kiểm tra thêm metadata. Không có cách nào miễn phí: mỗi lựa chọn đổi giữa tính đơn giản, khả năng truy cập, overhead và độ an toàn khi đọc dữ liệu lỗi.

## Kiểu số cần quy tắc về byte

Giả sử một trường lưu số nguyên `0x01020304` trong bốn byte. **Big-endian** ghi byte có trọng số lớn trước: `01 02 03 04`. **Little-endian** ghi byte có trọng số nhỏ trước: `04 03 02 01`. Cả hai đều hợp lệ. Bên giải mã phải biết quy tắc mà format quy định, chứ không thể nhìn bytes rồi đoán từ bộ xử lý đang chạy.

Kiểu số còn cần quy định số byte, signed hay unsigned, và cách mã hóa. Một số format dùng kích thước cố định; một số dùng số nguyên độ dài biến đổi để số nhỏ tốn ít byte. Với số thực IEEE 754, sign, exponent và fraction được đóng trong một mẫu bit hữu hạn. Nhiều giá trị thập phân không có biểu diễn nhị phân hữu hạn; phép tính có thể cho giá trị gần đúng. “Lưu được trong trường số thực” không đồng nghĩa “giữ chính xác số tiền”.

## Ví dụ: mã khách lớn và số tiền

Xét hồ sơ giả định sau:

| Trường | Giá trị cần giữ | Điều phải nói rõ |
| --- | --- | --- |
| `customer_id` | `9007199254740993` | Số này lớn hơn số nguyên liên tiếp an toàn của JavaScript `Number`; không nên giả định mọi JSON consumer giữ được chính xác nếu nhận nó như number. |
| `amount` | `19.99 USD` | Cần giữ chính xác thập phân và quy ước đơn vị/scale; nếu lưu integer cents thì hợp đồng phải xác nhận tiền tệ này có scale 2 và cách xử lý hoàn tiền. |
| `name` | `"An"` | Cần biết encoding ký tự và cách tìm hết chuỗi. |
| `discount` | chưa có giá trị | Phân biệt “chưa biết”, “không áp dụng” và “trường không được gửi”. |
| `receipt_bytes` | một BLOB tùy ý | Đây là bytes, không mặc nhiên là văn bản UTF-8. |

Định dạng có thể giữ cùng một ý nghĩa theo những cách khác nhau:

| Format | Ví dụ biểu diễn | Điều cần để ý |
| --- | --- | --- |
| JSON | `{"customerId":"9007199254740993","amount":"19.99","name":"An","discount":null}` | JSON phân biệt string và number nhưng không định nghĩa kiểu integer riêng với float hay scale tiền tệ. Dùng string ở đây là một hợp đồng ứng dụng có chủ đích; consumer phải biết cách kiểm tra và diễn giải. |
| XML | `<record><customerId>9007199254740993</customerId><amount>19.99</amount></record>` | Phần thân phần tử là text; schema hoặc hợp đồng ngoài phải nói đó là integer, decimal hay chuỗi và cách xác thực. |
| CSV | `customer_id,amount,name,discount` rồi `9007199254740993,19.99,An,` | CSV chủ yếu là hàng/cột văn bản. Ô trống không tự nói đó là null, chuỗi rỗng, hay bị bỏ qua; quoting và dấu phẩy bên trong field cũng phải có quy tắc. |
| Binary có schema | `field-id + type/length + value` theo schema đã thống nhất | Có thể không ghi lặp tên trường và thường gọn hơn; muốn đọc đúng cần format/schema tương ứng. Cách mã hóa cụ thể khác nhau giữa các format. |

Bảng chỉ ra một điểm quan trọng: **format bên ngoài không tự quyết định semantics nghiệp vụ**. JSON string `"19.99"` vẫn cần hợp đồng nói đó là USD, số thập phân có hai chữ số hay một biểu diễn khác. Nếu database dùng `DECIMAL`, driver và ứng dụng còn phải thống nhất cách chuyển kiểu; không nên mặc định một ngôn ngữ sẽ nhận decimal chính xác nếu thư viện parse nó thành số thực nhị phân.

### Schema kiểm tra hình dạng, không quyết định cách tiến hóa

JSON Schema và XML Schema có thể mô tả kiểu, field bắt buộc, giới hạn giá trị và quy tắc kiểm tra sâu hơn, chẳng hạn một chuỗi phải khớp mẫu. Chúng có thể giúp kiểm tra dữ liệu tại biên, nhưng không tự giữ ứng dụng khỏi thay đổi schema thiếu tương thích. Schema cũng có thể phức tạp; JSON Schema còn có lựa chọn cho phép hoặc từ chối field không khai báo. Nếu bên đọc từ chối field mới, dữ liệu do phiên bản mới ghi có thể không qua được; nếu bên đọc nhận rồi ghi lại mà bỏ field lạ, thông tin có thể mất. Phải biết validator đang dùng schema mở hay đóng và cách nó xử lý field chưa biết.

Ví dụ, ta muốn một JSON object hoạt động như map: mỗi khóa là một chuỗi chỉ gồm chữ số, còn giá trị luôn là chuỗi. Trong JSON, khóa của object vẫn là văn bản; biểu thức chính quy chỉ kiểm tra dạng của khóa, không biến nó thành số nguyên.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "patternProperties": {
    "^[0-9]+$": { "type": "string" }
  },
  "additionalProperties": false
}
```

`patternProperties` áp dụng schema của value cho các thuộc tính có tên khớp mẫu. Với `additionalProperties: false`, một khóa khác mẫu bị từ chối; bỏ ràng buộc này hoặc cho phép thuộc tính bổ sung tạo ra mô hình mở, nơi schema có thể nhận thêm khóa chưa biết. Mô hình mở giúp dữ liệu mới đi qua reader cũ dễ hơn, còn mô hình đóng giúp phát hiện field sai chính tả hoặc ngoài hợp đồng sớm hơn. JSON Schema còn có `if`/`then`/`else`, kiểu được đặt tên và tham chiếu schema bên ngoài. Những công cụ này diễn đạt được quy tắc phong phú, nhưng cũng làm schema khó đọc, khó kiểm tra tính tương thích và khó vận hành hơn—đặc biệt khi phải truy xuất schema từ nơi khác. XML Schema gặp kiểu đánh đổi tương tự.

### Số nguyên lớn và số thực

JSON có một cú pháp number chung. Nhiều consumer chuyển token đó thành IEEE-754 binary64; JavaScript `Number` chỉ biểu diễn chính xác mọi số nguyên liên tiếp đến `2^53 - 1`. Mã định danh lớn hơn giới hạn này nên được giữ dưới dạng chuỗi, hoặc truyền qua một schema/kiểu số nguyên lớn mà tất cả consumer hỗ trợ thống nhất. ID thường dùng để nhận diện, không để tính toán; đổi nó thành số thực có thể khiến hai ID khác nhau trở thành cùng một giá trị.

Số tiền thường cần quy tắc chính xác. Có thể dùng kiểu decimal được hỗ trợ xuyên suốt, hoặc integer theo đơn vị nhỏ nhất nếu miền nghiệp vụ và tiền tệ cho phép. Chẳng hạn `1999` cents chỉ có nghĩa là `19.99 USD` khi scale và currency được lưu hoặc cố định rõ. Không lấy `FLOAT`/`DOUBLE` làm đường tắt chỉ vì giá trị trông như hai chữ số thập phân.

### Chuỗi, bytes và độ rỗng

JSON và XML biểu diễn chuỗi Unicode; chúng không có một giá trị byte tùy ý để nhét raw trực tiếp vào string. Nếu cần đưa bytes vào văn bản, ta có thể dùng Base64, nhưng kích thước thường tăng xấp xỉ một phần ba và cần thêm bước encode/decode. Với BLOB lớn, lưu binary trực tiếp trong một format hỗ trợ binary có thể phù hợp hơn; quyết định còn phụ thuộc vào cách DB lưu, sao lưu và truy vấn nội dung.

Ba trạng thái sau không nên nhập làm một:

1. **Giá trị null**: trường tồn tại và được nói rõ là không có giá trị, nếu schema cho phép.
2. **Trường vắng mặt**: người ghi không gửi field đó; đây có thể là mặc định, dữ liệu cũ, hoặc chủ ý “không thay đổi”.
3. **Chuỗi rỗng**: giá trị có mặt nhưng có độ dài bằng không.

Trong JSON, `"discount": null`, không có khóa `discount`, và `"discount": ""` là ba dữ liệu khác nhau. Một ứng dụng patch có thể hiểu field vắng là “giữ nguyên” và null là “xóa”, nhưng đó là hợp đồng của ứng dụng chứ JSON không tự áp đặt ý nghĩa ấy. Trong CSV, ô rỗng cần quy ước bổ sung. Trong database, SQL `NULL` là trạng thái logic của cột; việc ánh xạ từ/đến JSON null hoặc field bị thiếu phải được định nghĩa rõ.

## Văn bản, binary không schema và binary có schema

JSON, XML và CSV dễ đọc bằng mắt, được hỗ trợ rộng và thường tiện cho trao đổi giữa nhiều ngôn ngữ. Đổi lại, field name lặp đi lặp lại có overhead; XML verbose; CSV không mang cấu trúc lồng nhau hay schema rõ; và việc parse vẫn cần thống nhất kiểu, escape, encoding và ý nghĩa của giá trị thiếu. CSV còn mơ hồ về chuỗi trống, dấu phân cách, dấu ngoặc kép và kiểu của một ô; khi thêm cột, writer, header và reader thường phải được cập nhật phối hợp. XML có thể phân biệt kiểu qua schema, nhưng nếu không có schema thì `19.99` vẫn chỉ là text.

Các biến thể binary của JSON/XML xuất hiện dưới nhiều dạng: MessagePack, CBOR, BSON, BJSON, UBJSON, BISON, Hessian và Smile là một số ví dụ phía JSON; WBXML và Fast Infoset là ví dụ phía XML. Chúng có thể giảm kích thước hoặc giúp parse thuận tiện hơn trong một số bối cảnh, nhưng không phổ biến rộng bằng JSON/XML dạng chữ. Một số format bổ sung kiểu như integer, floating-point riêng hoặc bytes; nhiều format vẫn giữ mô hình dữ liệu JSON/XML và phải ghi tên field vì không có schema ngoài định nghĩa chúng. Vì thế chúng không mặc nhiên gọn bằng format dùng schema để bỏ tên field; cũng không thể kết luận “binary luôn nhanh hơn” nếu chưa đo đúng dữ liệu, thư viện, thiết bị và cách sử dụng.

Hình MessagePack trong sách mã hóa record mẫu `{ "userName": "Martin", "favoriteNumber": 1337, "interests": ["daydreaming", "hacking"] }` thành 66 byte. Cùng JSON đó chiếm 81 byte sau khi bỏ khoảng trắng thừa. Đây là một phép so sánh cụ thể để thấy binary có thể gọn hơn, không phải benchmark đại diện cho mọi record hay mọi thư viện; mức tiết kiệm này có thể không đáng đổi lấy việc khó đọc trực tiếp hơn. Một số format khác như Cap’n Proto và FlatBuffers được thiết kế để reader có thể truy cập field trực tiếp từ buffer với ít thao tác sao chép hơn. Cách này có thể giúp một số workload, nhưng đi kèm layout và quy tắc truy cập riêng; “zero-copy” không phải đặc tính chung của mọi binary format.

Format binary có schema mô tả tên/kiểu trường bên ngoài từng record, rồi record chỉ lưu những gì cần để xác định trường và giá trị. Điều này tiết kiệm lặp tên và schema trở thành tài liệu cho dữ liệu. Đổi lại, reader cần tìm đúng schema; thay đổi schema phải tuân theo quy tắc tương thích. Protocol Buffers và Avro là hai ví dụ, nhưng cách chúng nhận diện trường và giải quyết schema khác nhau. Bài kế tiếp sẽ đi sâu reader/writer schema, field number, default và evolution; ở đây chỉ cần nhớ binary nhỏ gọn thường phải trả giá bằng một hợp đồng giải mã chặt hơn.

### Database cũng encode dữ liệu trên kết nối

Một ranh giới tương tự xuất hiện khi ứng dụng nói chuyện với database. Nhiều database có binary protocol riêng để gửi query và trả kết quả; server encode phản hồi, còn driver của database decode bytes đó thành kiểu dữ liệu trong ngôn ngữ ứng dụng. JDBC và ODBC đưa ra API chung cho ứng dụng, nhưng không có nghĩa mọi database dùng cùng wire format. Vì thế cần phân biệt API mà code gọi, protocol trên kết nối và schema của dữ liệu được lưu.

## Vì sao không nên serialize object theo riêng một ngôn ngữ?

Một serializer gắn trực tiếp với class và runtime có thể rất tiện: đưa object vào hàm, nhận bytes, rồi gọi hàm ngược lại. Java serialization, Python `pickle` và Ruby `Marshal` là ví dụ về định dạng gắn với hệ sinh thái ngôn ngữ. Dữ liệu lúc đó có thể phụ thuộc vào tên class, phiên bản runtime, cấu trúc nội bộ hoặc quy ước chỉ ngôn ngữ đó hiểu. Một chương trình viết bằng ngôn ngữ khác có thể không đọc được; nâng cấp code có thể đổi cấu trúc; dữ liệu tồn tại nhiều năm có thể sống lâu hơn phiên bản serializer.

Một rủi ro nghiêm trọng hơn là một số cơ chế giải mã object cho phép tạo instance của class theo dữ liệu đầu vào. Nếu nhận bytes không đáng tin cậy, việc deserialize có thể kích hoạt hành vi nguy hiểm hoặc thực thi code tùy thư viện và cấu hình. Không deserialize dữ liệu không đáng tin chỉ vì nó “đã được serialize”. Dùng format có cấu trúc giới hạn, xác thực đầu vào và kiểm tra phiên bản.

## Định dạng cũng là một hợp đồng lưu trữ

Database có thể lưu record thành fields có độ dài, offsets, slots hoặc pages. Khi nhiều record có schema cố định, format có thể dùng vị trí field thay vì ghi tên field lặp lại. Trường biến độ dài có thể dùng offset và length để tìm nhanh. Ở cấp page, một slotted page tách vùng mô tả vị trí khỏi vùng chứa cell; khi record dịch chuyển bên trong page, slot có thể giữ cách tham chiếu ổn định trong phạm vi page. Đây là cách nối từ encoding của một giá trị sang tổ chức dữ liệu vật lý; từng engine có format riêng.

Format lưu trên đĩa còn phải nghĩ tới version và khả năng mở lại dữ liệu lâu năm. Một file format có thể dùng header/magic/version để xác định cách giải mã. Đó là câu hỏi về cách đọc bytes đã lưu. Nó liên quan nhưng không đồng nhất với schema ứng dụng hay phiên bản API; bài sau sẽ tập trung vào reader và writer dùng các schema khác nhau.

Một bản dump database thường được ghi một lượt rồi giữ nguyên, nên format container như Avro Object Container File phù hợp khi cần lưu nhiều record cùng writer schema trong header. Nếu bản dump chủ yếu phục vụ truy vấn phân tích, định dạng columnar như Parquet có thể hợp hơn vì dữ liệu được tổ chức cho việc đọc theo cột. Khi copy dữ liệu sang archive, ta có thể encode bản sao theo schema hiện tại để thống nhất snapshot dù dữ liệu live còn nhiều schema lịch sử; lợi ích đó phải cân cùng chi phí encode lại và cách archive sẽ được đọc.

## Chọn format bằng câu hỏi cụ thể

Trước khi chọn, hãy trả lời:

- Dữ liệu được ghi ở đâu và ai sẽ đọc nó: cùng một process, nhiều ngôn ngữ, database lâu dài, hay file trao đổi?
- Consumer có cần đọc bằng mắt không, hay compactness/parse cost là yếu tố đã đo được?
- Kiểu nào phải giữ chính xác: ID lớn, decimal, thời gian, enum, bytes hay giá trị thiếu?
- Schema nằm ở đâu, reader tìm đúng schema bằng cách nào, và dữ liệu cũ được đọc ra sao sau khi code đổi?
- Input có đáng tin không; decoder giới hạn kích thước, độ sâu và loại object được tạo thế nào?

Với log gỡ lỗi hoặc trao đổi đơn giản giữa hệ thống khác ngôn ngữ, JSON có thể dễ vận hành. Với bảng phẳng cần nhập/xuất, CSV có thể tiện nếu có quy ước rõ cho null, quoting và type. Với nhiều record lưu lâu, schema-based binary có thể giảm lặp và giúp kiểm soát kiểu, miễn là quản lý schema/version nghiêm túc. Với payload nhị phân lớn, đừng biến bytes thành văn bản nếu không cần.

Không chọn chỉ vì benchmark một con số hoặc vì đuôi file. Hãy thử một record thật gồm ID lớn, tiền, Unicode, null/absent và BLOB; encode rồi decode qua đúng thư viện sẽ dùng. So sánh giá trị trước–sau, kể cả round trip qua ngôn ngữ khác và dữ liệu được ghi bởi phiên bản cũ.

## Tự kiểm tra

1. **Vì sao không thể ghi nguyên object trong RAM xuống đĩa?** Vì con trỏ và bố trí nội bộ phụ thuộc vào process/runtime. Cần format có quy tắc độc lập để bên đọc tái dựng giá trị.
2. **Bytes `01 02 03 04` là số nào?** Chưa biết nếu chưa biết độ rộng, signedness và endianness. Với số 4-byte `0x01020304`, đó là big-endian; little-endian của cùng số là `04 03 02 01`.
3. **Vì sao mã `9007199254740993` nên cẩn thận khi đi qua JSON?** Một consumer như JavaScript `Number` không thể giữ chính xác mọi số nguyên lớn hơn `2^53 - 1`. Có thể dùng string hoặc hợp đồng integer lớn tương thích giữa mọi bên.
4. **`discount: null` có giống bỏ hẳn `discount` không?** Không. Null là giá trị tường minh; vắng mặt có thể mang nghĩa khác do schema hoặc ứng dụng quy định.
5. **Binary có luôn nhanh và nhỏ hơn JSON không?** Không. Binary không schema có thể vẫn lặp field name; hiệu năng phụ thuộc format, dữ liệu, parser và cách dùng. Phải đo theo trường hợp thật.
6. **Vì sao serializer riêng của ngôn ngữ có thể nguy hiểm?** Dữ liệu có thể phụ thuộc runtime/class và một số decoder có thể khởi tạo object theo input; input không đáng tin cần decoder an toàn và giới hạn rõ.

## Format cũng quyết định dữ liệu sống qua thay đổi thế nào

Điều cần nhớ là format quyết định cách đọc bytes, còn schema và hợp đồng quyết định bytes ấy có nghĩa gì. Một record chỉ đáng tin khi writer và reader thống nhất kiểu, ranh giới, giá trị thiếu, precision và cách xử lý thay đổi. Như phần tổng kết chương 5 nhấn mạnh, lựa chọn format còn ảnh hưởng đến kích thước dữ liệu và khả năng nâng cấp hệ thống an toàn.

Tổng kết chương 5 gom các lựa chọn này thành vài nhóm. Bảng dưới không xếp hạng format; nó nhắc ta hỏi ai sẽ đọc dữ liệu, cần schema đến đâu và dữ liệu phải sống qua những thay đổi nào.

| Nhóm format | Điểm mạnh | Giới hạn cần nhớ |
| --- | --- | --- |
| Serializer gắn với một ngôn ngữ | Thường tiện trong cùng runtime. | Khó chia sẻ giữa ngôn ngữ và có thể không tương thích khi code/runtime đổi. |
| Format văn bản như JSON, XML, CSV | Phổ biến, có thể đọc bằng mắt và dễ trao đổi. | Schema có thể không có hoặc chỉ là tùy chọn; kiểu số và chuỗi nhị phân dễ mơ hồ nếu các reader không thống nhất. |
| Binary dựa trên schema như Protobuf và Avro | Có thể gọn, encode hiệu quả và định nghĩa rõ cách writer/reader xử lý thay đổi. | Muốn đọc nội dung phải có decoder cùng schema phù hợp; bytes không tự trở nên dễ đọc cho con người. |

Qua database, cùng một nguyên tắc thành đường đi cụ thể: tiến trình ghi encode giá trị trước khi lưu; tiến trình đọc phải decode giá trị ấy sau này. Vì dữ liệu có thể sống lâu hơn phiên bản code đã tạo ra nó, chọn format luôn kéo theo câu hỏi về schema và compatibility.


### Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2, chương 5, PDF trang 185–193, 201, 204 và 216: encoding/decoding, language-specific serialization, JSON/XML/CSV, precision, binary variants, schema trade-offs, protocol/driver giữa ứng dụng với database và ý tổng kết về khả năng tiến hóa. Phần Protocol Buffers/Avro trang 194–200 được rà để xác định ranh giới và dành chi tiết schema resolution cho bài 11.
- Alex Petrov, *Database Internals*, chương 3, PDF trang 86–95, 96–100 và 101–107: file format, endian, primitive/variable-size values, offset–length, page/cell/slot layout và format versioning.


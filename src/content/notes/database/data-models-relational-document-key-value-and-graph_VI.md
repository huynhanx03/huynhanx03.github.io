---
title: "Chọn mô hình dữ liệu theo cách truy cập"
category: "Database"
tags: ["database", "data-models", "relational", "document", "key-value", "graph"]
description: "So sánh mô hình quan hệ, document, key-value và graph bằng cùng một hồ sơ khách hàng; chọn theo cách dữ liệu được đọc, nối, sửa và giữ nhất quán."
updated: 2026-11-05
translationKey: "database/data-models-relational-document-key-value-and-graph"
---

Một hồ sơ khách hàng có tên, vùng sinh sống, nơi từng làm việc và thông tin liên hệ. Nếu trang hồ sơ luôn cần hiển thị tất cả cùng lúc, ta có thể muốn lưu chúng gần nhau. Nhưng công ty, vùng địa lý và bình luận cũng được dùng ở nhiều màn hình khác; nếu sao chép tên công ty vào mọi hồ sơ, lúc công ty đổi tên ta phải cập nhật rất nhiều bản sao.

Đây là một quyết định về **mô hình dữ liệu**: ứng dụng sẽ biểu diễn sự vật, mối quan hệ và đường truy cập thường gặp ra sao. Ta dùng cùng một ví dụ hồ sơ để xem mô hình quan hệ, document, key-value và graph khác nhau ở đâu. Mục tiêu không phải tìm một mô hình thắng mọi trường hợp. Ta muốn thấy mỗi lựa chọn giúp một số thao tác trở nên tự nhiên hơn và làm một số việc khác tốn kém hơn.

## Mô hình dữ liệu nằm giữa nghiệp vụ và bytes

Ta có thể nhìn database qua nhiều lớp. Ở lớp ứng dụng, ta nói về người, tổ chức và việc làm. Mô hình dữ liệu logic biểu diễn chúng thành bảng, document hoặc node và edge. Database sau đó biến mô hình logic thành page, index và bytes trong bộ nhớ, ổ đĩa hoặc mạng; phần cứng lại biểu diễn bytes bằng trạng thái vật lý của nó. Mỗi lớp che bớt chi tiết của lớp bên dưới để ta có thể thay đổi cách cài đặt mà không phải viết lại mọi truy vấn.

Vì vậy, biết một hệ thống dùng mô hình document chưa cho ta biết document được mã hóa hay ghi xuống đĩa thế nào. Hai database cùng nhận JSON vẫn có thể khác cách tạo index, đọc một trường con và ghi khi document đổi. Ta tách câu hỏi về mô hình logic trong bài này khỏi encoding và storage engine ở các bài sau.

Mô hình cũng không đồng nghĩa với ngôn ngữ truy vấn. Với SQL, Cypher hay SPARQL, ta mô tả **muốn nhận kết quả nào**: điều kiện dữ liệu phải thỏa, rồi có thể sắp xếp, nhóm hoặc tổng hợp ra sao. Ta không phải chỉ định từng bước **làm thế nào** để lấy kết quả. Query optimizer có thể chọn index, thuật toán và thứ tự JOIN, thậm chí chia việc cho nhiều lõi CPU hoặc nhiều máy. Nếu tự viết thuật toán, ứng dụng phải tự tổ chức các bước ấy. Nhờ tách ý định truy vấn khỏi cách thực hiện, database có thể cải thiện engine mà không bắt ta đổi query; nhưng declarative không bảo đảm query nào cũng rẻ. Ta sẽ xem cách đọc kế hoạch thực thi ở bài query processing; phần graph sẽ có bài riêng.

## Bắt đầu từ những gì ứng dụng cần đọc và thay đổi

Hãy tưởng tượng một trang hồ sơ cần tên, ảnh đại diện, vùng hiện tại, vài vị trí công việc gần nhất và liên kết liên hệ. Màn hình tìm kiếm lại cần tìm mọi người từng làm cho một công ty. Một trang khác mở bình luận mới nhất về người đó. Ba màn hình cùng nói về “hồ sơ”, nhưng không nhất thiết cần cùng một cách lấy dữ liệu.

Ta mô tả dữ liệu trước khi chọn cách lưu:

- Một người có một hồ sơ; hồ sơ có thể có nhiều vị trí công việc.
- Mỗi vị trí gắn với một tổ chức; một tổ chức có thể xuất hiện trong nhiều hồ sơ.
- Một người có thể có nhiều phương thức liên hệ.
- Một người có thể nhận nhiều bình luận; bình luận có thể do một người khác viết.
- Tên tổ chức hiện tại có thể đổi, nhưng tên trên một hợp đồng cũ có thể cần giữ nguyên như lúc ký.

Những quy tắc này cho ta biết nơi có quan hệ một-nhiều, nhiều-nhiều, dữ liệu dùng chung và dữ liệu lịch sử. Chúng cũng giúp trả lời câu hỏi quan trọng hơn “bảng hay JSON”: phần nào thường được đọc cùng nhau, phần nào thay đổi độc lập, và phần nào cần được tìm theo chiều ngược lại?

**Cardinality** mô tả một đối tượng có thể liên hệ với bao nhiêu đối tượng khác: một-một, một-nhiều hay nhiều-nhiều. Cùng một quan hệ nghiệp vụ có thể được biểu diễn theo các cách khác nhau, nhưng cách lưu cần hỗ trợ đúng những truy vấn và quy tắc mà ứng dụng phải giữ.

## Mô hình quan hệ: sự thật tách theo đối tượng, nối bằng khóa

Trong mô hình quan hệ, mỗi **relation** (thường được gọi là bảng trong SQL) là tập các **tuple** (thường được gọi là dòng) cùng cấu trúc. Các tuple không có thứ tự cố định; nếu cần kết quả theo thứ tự, query phải yêu cầu sắp xếp. Mỗi bảng mô tả một loại sự thật có cấu trúc. Một biểu diễn đơn giản có thể gồm:

| Bảng | Một dòng đại diện cho |
| --- | --- |
| `users` | Một người và các thuộc tính hiện tại của họ. |
| `organizations` | Một tổ chức dùng chung. |
| `positions` | Một lần một người làm việc tại một tổ chức. |
| `comments` | Một bình luận về một hồ sơ. |

Bảng `positions` có thể chứa `user_id`, `organization_id`, `title`, `started_on` và `ended_on`. Quan hệ người–tổ chức là nhiều-nhiều: một người có thể làm ở nhiều tổ chức, một tổ chức có nhiều người. Mỗi dòng trong `positions` ghi lại một lần kết nối cụ thể; `user_id` và `organization_id` là hai đầu của quan hệ đó.

Ta có thể tìm tất cả người từng làm tại tổ chức O7 bằng cách lọc `positions` theo `organization_id`, rồi nối sang `users`. Để truy vấn hiệu quả theo cả hai hướng, hệ thống có thể cần index phù hợp trên hai cột khóa ngoại. Index giúp đọc theo đường đã chọn nhưng cũng tốn dung lượng và phải được cập nhật khi ghi; nó không miễn phí.

Việc phải JOIN không tự động là dấu hiệu thiết kế kém. JOIN nối lại những sự thật đã được đặt ở nơi riêng: đổi tên O7 thì sửa một dòng trong `organizations`, không phải mọi hồ sơ từng nhắc đến tổ chức đó. Đổi lại, một trang cần nhiều phần của hồ sơ có thể phải đọc nhiều bảng hoặc thực hiện một truy vấn phức tạp hơn. Ta cân bằng chi phí đó với tính đúng đắn khi dữ liệu thay đổi.

Vùng địa lý là một quan hệ nhiều-một khác: nhiều người có thể cùng thuộc vùng R4. Lưu `region_id` trỏ tới một bản ghi vùng chuẩn giúp tránh nhiều cách viết cho cùng một nơi, phân biệt các nơi trùng tên và đổi tên vùng ở một chỗ. ID chỉ có ý nghĩa trong database; nó có thể giữ nguyên dù tên hiển thị đổi. Danh sách chuẩn còn có thể giữ thông tin vị trí để hiển thị tên theo ngôn ngữ của người xem hoặc tìm những người ở một vùng địa lý như bờ Đông nước Mỹ. Chỉ một chuỗi “Washington, DC” không cho biết các quan hệ ấy. Nếu ứng dụng chỉ nhận một dòng địa chỉ tự do và không cần tìm theo vùng, lưu nguyên văn có thể hợp lý hơn; quyết định phụ thuộc vào cách dữ liệu được dùng.

## Document: gom một cây dữ liệu thường được đọc cùng nhau

Nếu một trang hồ sơ thường hiển thị tên, vùng, vài vị trí gần đây và liên hệ cùng lúc, ta có thể nhóm các phần thuộc riêng người đó thành một document:

~~~json
{
  "user_id": "U17",
  "name": {"first": "Linh", "last": "Nguyễn"},
  "region_id": "R4",
  "positions": [
    {
      "organization_id": "O7",
      "title": "Kỹ sư",
      "started_on": "2022-03"
    }
  ],
  "contact": {
    "website": "https://example.test",
    "public_email": "linh@example.test"
  }
}
~~~

Một lần đọc document có thể lấy được nhiều trường liên quan mà không cần ghép nhiều bảng. Đây là **locality**: dữ liệu ứng dụng thường dùng cùng nhau được đặt gần nhau trong biểu diễn hoặc cách lưu trữ. Với cấu trúc dạng cây, như hồ sơ chứa một số mục con thuộc riêng hồ sơ đó, document có thể khớp khá tự nhiên với cách ứng dụng làm việc.

### Locality phụ thuộc vào phần dữ liệu ứng dụng thật sự đọc

Nhiều database lưu document như một giá trị liên tục được mã hóa thành JSON, XML hoặc định dạng nhị phân như BSON. Nếu trang thường đọc gần hết document, một lần tra có thể rẻ hơn nhiều lượt tra index và lần đọc đĩa khi dữ liệu bị tách qua nhiều bảng. Nhưng locality đảo chiều thành lãng phí nếu trang chỉ cần một trường từ document rất lớn. Nhiều engine cũng phải ghi lại phần lớn hoặc toàn bộ document khi cập nhật; vì vậy, hãy giữ document vừa phải và tránh hàng loạt cập nhật nhỏ, thường xuyên. Chi tiết cụ thể tùy engine.

Gom dữ liệu gần nhau không chỉ dành cho document database. Một số hệ quan hệ cũng có cách đặt các dòng liên quan cạnh nhau: Cloud Spanner có interleaved tables; Oracle có multi-table index cluster tables. Hệ wide-column như HBase hoặc Accumulo gom các cột có cùng mục đích vào column family. Đây là lựa chọn tổ chức lưu trữ của từng sản phẩm; không nên suy ra mọi database quan hệ hay document đều có cùng layout.

Locality chỉ có lợi khi ứng dụng thật sự đọc phần lớn document cùng nhau. Nếu màn hình chỉ cần tên, nhưng hệ thống phải tải và truyền một document rất lớn chứa hàng chục nghìn bình luận, gom tất cả vào một chỗ làm việc đọc nặng hơn. Nếu chỉ sửa một trường nhỏ mà engine phải ghi lại cả document, cách cập nhật đó cũng có thể tốn kém hơn. Cách lưu vật lý khác nhau theo sản phẩm, vì vậy cần đo trên engine cụ thể; không nên suy ra mọi document database đều ghi toàn bộ JSON theo cùng một cách.

Một danh sách nhỏ, có giới hạn và thuộc riêng hồ sơ—chẳng hạn vài liên hệ—thường dễ nhúng hơn danh sách có thể tăng vô hạn. Bình luận có vòng đời riêng, được phân trang và tìm theo thời gian; ta thường có lý do để lưu chúng thành các bản ghi riêng, chỉ giữ `user_id` tham chiếu về hồ sơ. Quy tắc hữu ích là gom những gì có chung vòng đời và thường được đọc cùng nhau; tách những gì tăng không giới hạn, được truy vấn độc lập hoặc thay đổi theo nhịp khác.

### Ngôn ngữ truy vấn document khác nhau theo sản phẩm

Một số document database chỉ cho tra theo khóa chính; số khác có secondary index để lọc trường bên trong document, hoặc có ngôn ngữ biểu đạt phong phú hơn. XML thường đi cùng XQuery/XPath. Với JSON, JSON Pointer và JSONPath cung cấp cách chỉ tới một phần của cấu trúc. MongoDB có aggregation pipeline để lọc, nhóm và tổng hợp dữ liệu. Tên cú pháp chưa cho biết engine có index nào hoặc query sẽ tốn bao nhiêu lượt đọc—cần xem khả năng của sản phẩm và kế hoạch thực thi.

Ví dụ, cùng câu hỏi “mỗi tháng đã quan sát được bao nhiêu cá mập?” có thể viết bằng SQL:

~~~sql
SELECT date_trunc('month', observation_timestamp) AS observation_month,
       SUM(num_animals) AS total_animals
FROM observations
WHERE family = 'Sharks'
GROUP BY observation_month;
~~~

Trong PostgreSQL, `date_trunc('month', ...)` đưa thời điểm về đầu tháng, nên các tháng của hai năm khác nhau không bị gộp nhầm. Một MongoDB aggregation pipeline có thể diễn đạt cùng việc lọc và nhóm bằng toán tử JSON:

~~~js
db.observations.aggregate([
  { $match: { family: "Sharks" } },
  {
    $group: {
      _id: {
        year: { $year: "$observationTimestamp" },
        month: { $month: "$observationTimestamp" }
      },
      total_animals: { $sum: "$numAnimals" }
    }
  }
])
~~~

Hai cách viết có cú pháp khác nhưng cùng nêu kết quả cần tính; pipeline dùng các stage JSON như `$match` và `$group`, còn SQL dùng `WHERE` và `GROUP BY`. Việc chọn tên ngôn ngữ không thay thế việc hiểu semantics, index và chi phí query.

### Mục lồng nhau có thể cần danh tính và thứ tự riêng

Một mục nằm trong document không phải lúc nào cũng có thể được tham chiếu độc lập. Nếu một công việc cần URL riêng, được sửa riêng hoặc được liên kết từ nơi khác, cách gọi “mục thứ hai trong danh sách vị trí của người U17” rất mong manh: chèn hoặc xóa phần tử có thể làm vị trí đó trỏ sang mục khác. Một hàng quan hệ có ID riêng thuận tiện hơn khi mỗi mục cần được nhận diện trực tiếp.

JSON array biểu diễn thứ tự một cách tự nhiên. Ngược lại, các dòng trong mô hình quan hệ không có thứ tự mặc định; query phải yêu cầu `ORDER BY`. Nếu người dùng được kéo-thả để sắp xếp danh sách, ta có thể lưu số thứ tự nguyên, nhưng chèn vào giữa có thể buộc cập nhật lại nhiều số; hoặc dùng danh sách liên kết bằng ID hay fractional indexing. Mỗi cách có chi phí cập nhật riêng, nên chọn theo tần suất thay đổi thứ tự và cách ứng dụng đọc danh sách.

## Quan hệ nhiều-nhiều không biến mất khi dùng document

Một vị trí công việc gắn hồ sơ với tổ chức. Nếu tổ chức O7 xuất hiện trong nhiều hồ sơ, ta có thể lưu `organization_id` trong từng vị trí. Khi muốn tìm ngược từ tổ chức đến người, database cần khả năng lập chỉ mục trên trường đó; ứng dụng cũng có thể phải truy vấn nhiều document nếu hệ thống không cung cấp truy vấn phù hợp.

Không phải document database nào cũng hỗ trợ JOIN. Một số hệ thống yêu cầu ứng dụng đọc ID rồi gửi truy vấn khác để lấy thực thể được tham chiếu. MongoDB, chẳng hạn, có `$lookup` trong aggregation pipeline để nối `users.region_id` với vùng tương ứng:

~~~js
db.users.aggregate([
  { $match: { _id: 251 } },
  {
    $lookup: {
      from: "regions",
      localField: "region_id",
      foreignField: "_id",
      as: "region"
    }
  }
])
~~~

Kết quả ghép được đưa vào trường `region` dưới dạng danh sách. Đây là khả năng cụ thể của MongoDB; từ việc một database lưu JSON không thể suy ra nó có `$lookup`, JOIN hay cùng một ngữ nghĩa giao dịch.

Ta có thể nhúng tên tổ chức vào từng vị trí để trang hồ sơ hiển thị nhanh. Nhưng nếu O7 đổi tên, những document đã sao chép tên cũ không tự biết cần đổi. Lúc ấy ta phải chọn một quy tắc:

- Đọc tên hiện tại từ bản ghi tổ chức chuẩn mỗi khi cần.
- Cập nhật mọi bản sao như một thao tác được phối hợp và có thể kiểm tra lại.
- Giữ tên tại thời điểm làm việc nếu đó là ảnh chụp lịch sử có ý nghĩa.
- Chấp nhận bản sao có độ trễ, nếu màn hình chịu được dữ liệu cũ trong một khoảng thời gian xác định.

Nếu query cần đi theo quan hệ cả hai chiều, một cách làm là ghi ID tổ chức trong hồ sơ và ghi ID các hồ sơ liên quan trong document tổ chức. Cách đó lưu cùng một quan hệ ở hai nơi; nếu chỉ một phía được cập nhật, hai danh sách sẽ bất đồng. Mô hình chuẩn hóa có thể lưu quan hệ một lần rồi lập index cho cả `user_id` lẫn `organization_id`, để đọc theo hai hướng mà không tạo hai nguồn sự thật.

Đây là đánh đổi giữa chuẩn hóa và phi chuẩn hóa, không phải khác biệt tuyệt đối giữa hai họ database. Mô hình quan hệ cũng có thể lưu JSON; document store cũng có thể lưu tham chiếu và dữ liệu đã chuẩn hóa. Khi nhân bản một giá trị, ta tốn thêm dung lượng, code và thao tác ghi; nếu cập nhật thiếu một bản, dữ liệu trở nên mâu thuẫn. Ta cần chỉ rõ bản nào là nguồn sự thật, bản sao được cập nhật khi nào, và cách phát hiện khi chúng lệch nhau. Transaction có thể giúp gộp nhiều cập nhật nguyên tử nếu hệ thống hỗ trợ đúng phạm vi đó; nếu một quy trình dừng giữa chừng, cần biết trạng thái nào còn lại.

Thông thường, chuẩn hóa chỉ ghi một bản nên giảm dung lượng và công sức ghi, nhưng lúc đọc có thể cần JOIN. Phi chuẩn hóa thường rút bớt JOIN và giúp một số đường đọc nhanh hơn, đổi lại phải ghi nhiều bản và giữ chúng đồng bộ. Đây là xu hướng, không phải cam kết hiệu năng của mọi engine. Với workload giao dịch OLTP, nơi cả đọc lẫn cập nhật cần phản hồi tốt, chuẩn hóa thường là điểm xuất phát hợp lý. Kho phân tích thường nạp theo lô và chủ yếu chạy query đọc; ở đó có thể đáng đổi thêm dung lượng lấy dữ liệu phẳng hơn. Ở quy mô nhỏ đến vừa, JOIN thường chấp nhận được; ở quy mô rất lớn, chi phí JOIN có thể thành vấn đề, nên phải đo theo query và dữ liệu thật.

Ví dụ timeline trong sách cho thấy ta không nhất thiết phải sao chép mọi trường để tránh tính lại một JOIN. Timeline có thể lưu ID bài viết, ID người đăng và chút metadata để xác định reply hoặc repost. Khi hiển thị, hệ thống tra các ID để lấy nội dung, số lượt thích hiện tại và hồ sơ người đăng. Những dữ liệu này đổi thường xuyên; nhét chúng vào bản timeline vừa làm tăng dung lượng vừa khiến bản sao nhanh cũ. Thiết kế chỉ vật chất hóa tập ID và thứ tự cần đọc, còn các giá trị thay đổi liên tục vẫn lấy từ nguồn chuẩn. Chi phí tra các mục của một trang timeline gắn với số mục cần hiển thị và có thể được chia thành nhiều lượt tra; nó không tỷ lệ với tổng số người theo dõi trên toàn mạng. Đây là một lựa chọn theo workload, không phải quy tắc rằng materialized view nào cũng chỉ nên lưu ID.

Việc tra ID để hoàn thiện một timeline là một JOIN được thực hiện ở tầng ứng dụng. Nó có thể mở rộng tốt vì các bài viết và hồ sơ cần lấy có thể được tra song song; số mục cần hoàn thiện gắn với trang đang trả về, không tăng chỉ vì một tác giả có nhiều người theo dõi. Điều này tách chi phí đọc timeline khỏi chi phí fan-out khi một bài viết mới được ghi vào các timeline.

## Key-value: tra theo một khóa đã biết

Mô hình key-value có giao diện ý niệm đơn giản: đưa một khóa vào để lấy giá trị tương ứng. Ví dụ, khóa `profile:U17` có thể trỏ tới toàn bộ payload hồ sơ. Điều này thuận tiện nếu ứng dụng đã biết chính xác cần lấy hồ sơ nào.

Nhưng một giao diện key-value cơ bản không tự hiểu rằng bên trong giá trị có `region_id`, `organization_id` hay `last_name`. Nếu câu hỏi là “tìm tất cả người ở vùng R4” hoặc “ai từng làm tại O7?”, ứng dụng cần một cách tìm khác: quét giá trị, duy trì index phụ, hoặc dùng sản phẩm có thêm khả năng truy vấn. Khi một hệ thống cung cấp index theo trường, lọc hoặc JOIN, hãy đánh giá những tính năng đó của chính sản phẩm; đừng gán chúng cho mọi key-value store chỉ vì value chứa JSON.

Key-value phù hợp với truy cập có dạng “tôi đã biết key, hãy trả value”. Nó không tự nhiên nếu nghiệp vụ cần nhiều kiểu tìm kiếm, nối các thực thể, ràng buộc tham chiếu hoặc truy vấn theo khoảng. Ta có thể xây thêm cấu trúc phụ để hỗ trợ những truy vấn ấy, nhưng mỗi cấu trúc phụ cần cập nhật đúng khi dữ liệu gốc thay đổi. Câu hỏi cần đặt là liệu thao tác bổ sung đó có còn đơn giản và đáng tin cậy hay không.

## Graph: khi chính đường nối là dữ liệu cần khám phá

Hãy xem mạng lưới người, tổ chức và địa điểm. Một hồ sơ nối tới tổ chức; tổ chức nằm ở vùng; hai người có thể cùng tham gia một dự án. Nếu ứng dụng thường hỏi những câu đi qua nhiều bước—“tìm người làm cùng tổ chức với Linh, rồi chuyển sang tổ chức trước đó của họ”—các liên kết giữa đối tượng trở thành phần trung tâm của truy vấn.

Mô hình graph biểu diễn các **node** (như người, tổ chức, vùng) và **edge** có nhãn (như “làm việc tại”, “đặt tại”, “cùng dự án”). Edge có thể có thuộc tính như ngày bắt đầu/kết thúc. Truy vấn thường bắt đầu ở một node rồi lần theo các quan hệ để tìm đường phù hợp.

Graph không phải lựa chọn bắt buộc cho mọi quan hệ nhiều-nhiều. Một liên kết cố định, dễ dự đoán như “dòng đơn thuộc đơn hàng” thường được biểu diễn đơn giản bằng khóa ngoại và JOIN. Graph trở nên đáng cân nhắc khi kiểu quan hệ đa dạng, có nhiều bước, hoặc độ dài đường đi không biết trước. Chi tiết property graph, RDF, traversal và ngôn ngữ truy vấn được dành cho bài riêng về graph; ở đây chỉ cần định vị nó trên bản đồ mô hình.

## So sánh bằng cardinality và cách truy cập

| Dữ liệu | Cách biểu diễn thường gặp | Câu hỏi quyết định |
| --- | --- | --- |
| Một hồ sơ có vài phương thức liên hệ | Nhúng vào document hoặc bảng con | Các giá trị có giới hạn và thường được đọc cùng hồ sơ không? |
| Một hồ sơ có hàng triệu bình luận | Bảng/collection riêng, tham chiếu bằng `user_id` | Có cần phân trang, lọc theo thời gian và vòng đời độc lập không? |
| Nhiều người làm tại nhiều tổ chức | Bảng nối hoặc tham chiếu có index | Cần truy vấn thường xuyên theo cả người lẫn tổ chức không? |
| Lấy hồ sơ khi đã biết `user_id` | Khóa chính quan hệ, khóa document hoặc key-value | Ứng dụng chỉ tra theo khóa, hay còn tìm theo thuộc tính khác? |
| Lần theo nhiều mối quan hệ khác loại | Graph hoặc truy vấn đệ quy phù hợp | Truy vấn có cần khám phá đường đi nhiều bước không? |

Bảng này nêu lựa chọn hay gặp, không phải luật cứng. Engine, index, kích thước dữ liệu, mức ghi đồng thời, transaction và cách sản phẩm thực thi query đều ảnh hưởng kết quả. Một mô hình logic cũng không cho ta biết đầy đủ layout vật lý: hai hệ thống cùng cung cấp document có thể lưu, lập index và cập nhật document khác nhau.

## Schema vẫn tồn tại dù database gọi là “schemaless”

Với **schema-on-write**, cấu trúc được kiểm tra khi dữ liệu được ghi—chẳng hạn cột, kiểu, `NOT NULL`, khóa và constraint. Điều này giúp phát hiện một số dữ liệu sai gần nơi nó đi vào hệ thống. Đổi lại, thay đổi cấu trúc có thể cần migration, backfill hoặc triển khai tương thích nhiều phiên bản ứng dụng.

Với **schema-on-read**, dữ liệu có thể được ghi dưới nhiều hình dạng hơn; chương trình đọc quyết định cách diễn giải từng hình dạng. Điều đó hữu ích khi các bản ghi thực sự không đồng nhất hoặc hình dạng thay đổi nhanh. Nhưng schema không biến mất: code vẫn giả định trường nào tồn tại, giá trị có kiểu gì và trường hợp thiếu được xử lý ra sao. Một document thiếu `last_name` có thể làm lỗi reader nếu code không dự phòng. “Schemaless” thường có nghĩa database không áp cùng một schema tường minh cho mọi lần ghi, chứ không có nghĩa ứng dụng không có hợp đồng dữ liệu.

Có thể hình dung schema-on-read gần với kiểm tra kiểu động lúc chương trình chạy, còn schema-on-write gần với kiểm tra kiểu tĩnh lúc biên dịch. Cả hai đều có lợi và chi phí riêng; không có một lựa chọn thắng trong mọi tình huống. Schema linh hoạt đặc biệt hữu ích khi tập dữ liệu chứa nhiều loại bản ghi khác nhau hoặc khi cấu trúc đến từ một hệ thống bên ngoài mà ta không kiểm soát.

Giả sử hôm nay hồ sơ có trường `full_name`, ngày mai ta muốn tách thành `first_name` và `last_name`. Nếu chỉ bắt đầu ghi trường mới, ứng dụng cũ có thể vẫn đòi `full_name`; ứng dụng mới có thể gặp document cũ chưa có hai trường mới. Ta cần quyết định có đọc cả hai dạng trong giai đoạn chuyển tiếp không, có backfill dữ liệu cũ không, và khi nào an toàn để ngừng ghi trường cũ. Với schema-on-write, database có thể cưỡng chế hình dạng mới sau migration, nhưng các phiên bản ứng dụng vẫn cần một kế hoạch triển khai tương thích; với schema-on-read, phần tương thích thường chuyển nhiều hơn sang code đọc. Cả hai đều có chi phí vận hành.

Không phải migration nào cũng đắt như nhau. Trong nhiều hệ quan hệ, thêm một cột với giá trị mặc định `NULL` có thể nhanh, nhưng backfill bằng `UPDATE` phải ghi lại từng dòng nên có thể rất chậm trên bảng lớn. Một số thay đổi kiểu dữ liệu còn buộc database tạo lại cả bảng. Công cụ online có thể giảm thời gian khóa bảng, nhưng chạy migration lớn vẫn cần kế hoạch và quan sát vận hành. Khi backfill toàn bộ ngay không cần thiết, một cách khác là thêm cột nullable trước rồi điền dần khi bản ghi được đọc hoặc cập nhật.

Một schema linh hoạt có ích khi các bản ghi khác nhau có lý do nghiệp vụ rõ ràng để khác nhau. Nếu hầu hết hồ sơ phải có cùng các trường và cùng ràng buộc, việc không khai báo schema có thể chỉ dời lỗi sang runtime. Hãy chọn nơi thực thi hợp đồng dựa trên ai cần bảo vệ dữ liệu và hệ thống có bao nhiêu đường ghi.

## Object-relational mismatch không được ORM xóa bỏ hoàn toàn

Trong code, một hồ sơ có thể là object chứa các object con và danh sách. Trong database quan hệ, dữ liệu thường được chia thành hàng ở nhiều bảng rồi nối bằng khóa. Khoảng cách giữa hai cách biểu diễn này được gọi là **object-relational impedance mismatch**. Tên gọi mượn từ điện tử: hai mạch truyền tín hiệu tốt hơn khi đầu ra của mạch này khớp với đầu vào của mạch kia; chỗ không khớp có thể làm tín hiệu phản xạ. Trong phần mềm, “không khớp” nói đến việc phải chuyển qua lại giữa hai cấu trúc khác nhau, chứ không phải database hoạt động như một mạch điện.

ORM giúp ánh xạ object sang bảng và giảm lượng mã lặp khi chuyển dữ liệu giữa hai phía. Một số ORM còn hỗ trợ cache kết quả hoặc quản lý migration. Nhưng ORM không xóa khoảng cách giữa hai mô hình, cũng không thay đổi cardinality hay chi phí đọc. Nhiều ORM phục vụ chủ yếu ứng dụng OLTP; nhóm làm analytics vẫn cần hiểu schema quan hệ bên dưới. ORM thường tập trung vào database quan hệ, nên có thể không hỗ trợ tốt tổ hợp hệ thống gồm search engine, graph database và các loại NoSQL khác. Schema hoặc query được sinh tự động đôi khi không phù hợp cho người truy cập database trực tiếp, chạy chưa hiệu quả và khó tùy chỉnh đến mức làm mất lợi ích ban đầu của ORM.

N+1 là một ví dụ cụ thể: lấy 100 bình luận bằng một query, rồi phát thêm một query tìm tác giả cho từng bình luận, tổng cộng thành 101 query. Một JOIN có thể lấy bình luận và tên tác giả trong một lần; tùy ORM và đường truy cập, eager loading hoặc batch query cũng có thể gom các lần đọc. Cần xem query thực sự được tạo ra và chi phí của nó. ORM hữu ích cho ánh xạ lặp lại, nhưng không khiến mọi query tự động tốt và không tự quyết định document hay mô hình quan hệ là lựa chọn đúng.

## Chọn dựa trên câu hỏi cụ thể

Trước khi chọn, hãy viết một số truy vấn ứng dụng thực sự cần chạy:

1. Đối tượng nào được tra cứu bằng định danh đã biết?
2. Có cần tìm theo trường không phải khóa, và cần sắp xếp/lọc theo phạm vi nào?
3. Mối quan hệ nào phải đi theo cả hai chiều?
4. Phần nào luôn được đọc cùng nhau; phần nào cần phân trang hoặc có thể tăng không giới hạn?
5. Giá trị nào là nguồn sự thật, giá trị nào chỉ là bản sao để đọc nhanh?
6. Mức cũ của bản sao nào chấp nhận được, và cần kiểm tra/khôi phục lệch dữ liệu ra sao?
7. Thay đổi schema cần tương thích với những phiên bản ứng dụng nào?
8. Constraint, transaction và tính duy nhất cần được database bảo vệ đến đâu?

Sau đó đo bằng dữ liệu gần với kích thước, độ lệch và tần suất ghi dự kiến. So sánh số lần đọc, số dòng/byte phải truyền, chi phí cập nhật index, độ phức tạp đồng bộ bản sao và khả năng giữ invariant. “Ít JOIN hơn” chưa đủ để kết luận nhanh hơn: JOIN trên index phù hợp có thể rất hiệu quả, trong khi quét document lớn hoặc đồng bộ nhiều bản sao có thể đắt hơn.

### Những nhãn mô hình dữ liệu có lịch sử riêng

Edgar Codd đề xuất mô hình quan hệ vào năm 1970. Ban đầu đây là một đề xuất lý thuyết; nhiều người nghi ngờ liệu nó có thể chạy hiệu quả hay không. Đến giữa thập niên 1980, hệ quản trị quan hệ và SQL đã trở thành lựa chọn phổ biến cho dữ liệu có cấu trúc tương đối đều, và chúng vẫn giữ vai trò lớn trong phân tích dữ liệu. Trong thập niên 1970 và đầu thập niên 1980, mô hình network và hierarchical là các đối thủ chính. Object database xuất hiện rồi suy giảm vào cuối thập niên 1980 và đầu thập niên 1990; XML database nổi lên đầu những năm 2000 nhưng chỉ phổ biến trong một số ngách. “Object database” ở đây nói về mô hình dữ liệu, không phải object storage dùng để lưu file lớn.

NoSQL nổi lên trong thập niên 2010 như một nhãn chung cho nhiều ý tưởng—mô hình dữ liệu mới, schema linh hoạt hơn, khả năng mở rộng và phần mềm mã nguồn mở—chứ không phải tên của một công nghệ hay mô hình thống nhất. Document model, thường biểu diễn bằng JSON, trở nên phổ biến qua các sản phẩm như MongoDB và Couchbase; sau đó nhiều hệ quan hệ cũng thêm hỗ trợ JSON. NewSQL nhấn mạnh mục tiêu kết hợp khả năng mở rộng thường gắn với NoSQL với mô hình quan hệ và các đảm bảo transaction của database truyền thống. Các ý tưởng đó ảnh hưởng cách thiết kế database, còn hai nhãn này ít được nhắc hơn khi tính năng đã lan sang nhiều sản phẩm.

Các mô hình cũng hội tụ. Codd từng cho phép domain của một quan hệ là cấu trúc lồng nhau, không chỉ số hay chuỗi; nhiều thập kỷ sau, SQL mới phổ biến các kiểu và toán tử XML/JSON. Hệ quan hệ hiện có thể lưu JSON, truy vấn trường lồng và tạo index trên một số đường dữ liệu. Ở chiều kia, các document database như MongoDB, Couchbase và RethinkDB đã bổ sung JOIN/reference lookup, secondary index và query khai báo. Vì vậy, một hệ lai có thể kết hợp schema linh hoạt với quan hệ dùng chung. Hãy hỏi sản phẩm cụ thể biểu diễn, truy vấn và bảo vệ dữ liệu thế nào; nhãn “NoSQL”, “NewSQL”, “relational” hay “document” không bảo đảm hiệu năng hay ngữ nghĩa transaction giống nhau.

## Một số bài toán cần mô hình dữ liệu chuyên biệt

Quan hệ, document, key-value và graph là những mô hình quan trọng, nhưng không bao quát mọi cách tổ chức dữ liệu. Một cơ sở dữ liệu bộ gene có thể tối ưu cho việc tìm chuỗi tương tự; hệ thống sổ cái tài chính phải giữ các bút toán kép sao cho số dư và lịch sử có thể đối chiếu; một distributed ledger ghi nhận quyền sở hữu và chuyển giá trị; còn full-text search tổ chức nội dung theo từ để tìm tài liệu phù hợp. Mỗi bài toán làm nổi bật một dạng truy vấn và invariant riêng. DDIA chỉ nêu đây là những ví dụ về mô hình chuyên biệt; phần này không thay cho việc học cách các hệ đó hoạt động. Xem thêm bài về [full-text search và inverted index](/vi/notes/database/full-text-search-and-inverted-indexes/).

## Tự kiểm tra lựa chọn

**Một hồ sơ có ba liên hệ, nhưng số lượng liên hệ luôn nhỏ và trang hồ sơ luôn cần hiện cả ba. Nhúng hay tách?** Nhúng có thể hợp lý vì đó là tập con có giới hạn, thuộc riêng hồ sơ và thường được đọc cùng nhau. Nếu liên hệ cần được tìm độc lập, có định danh/vòng đời riêng hoặc tăng không giới hạn, bảng/collection riêng có thể phù hợp hơn.

**Vì sao lưu tên công ty vào mọi hồ sơ có thể gây lỗi?** Khi tên đổi, các bản sao có thể không được cập nhật cùng lúc. Nếu tên cần phản ánh hiện tại, hãy giữ một nguồn chuẩn và tra cứu/join hoặc cập nhật bản sao có kiểm soát. Nếu cần tên tại thời điểm ký hợp đồng, bản sao đó là snapshot lịch sử có chủ đích.

**Document chứa JSON có tự hỗ trợ tìm người theo `region_id` không?** Không thể kết luận từ định dạng JSON. Cần biết database có truy vấn trường đó hay không, index có hỗ trợ đường truy vấn đó không và chi phí cập nhật index ra sao.

**Dữ liệu gọi là schemaless có nghĩa không có schema?** Không. Reader vẫn giả định hình dạng dữ liệu; nếu bản ghi có nhiều phiên bản, code phải biết cách xử lý từng phiên bản. Hợp đồng có thể nằm ở database, ở code đọc, hoặc ở cả hai.

**Khi nào graph đáng cân nhắc hơn một bảng nối?** Khi câu hỏi thường xuyên lần theo nhiều loại quan hệ qua nhiều bước và độ dài đường đi khó biết trước. Với một quan hệ cố định có thể diễn đạt rõ bằng khóa ngoại và JOIN, graph có thể thêm nhiều khái niệm mà không đem lại lợi ích tương xứng.

### Nguồn và phạm vi

- *Designing Data-Intensive Applications*, 2nd ed., chương 3, PDF trang 89–107 và phần Summary pp.131–132: các lớp mô hình, truy vấn khai báo, object-relational mismatch, relational/document, locality, chuẩn hóa/phi chuẩn hóa, JOIN, quan hệ nhiều-nhiều, schema-on-read/write, migration, ngôn ngữ truy vấn document, sự hội tụ giữa mô hình và cách chọn mô hình; summary còn nêu các mô hình chuyên biệt cho tìm chuỗi gene, sổ cái tài chính, chuyển giá trị và tìm kiếm toàn văn. Ví dụ timeline và ID hydration ở trang 98–99. Mục star/snowflake ở trang 102–103 được dành cho bài về mô hình phân tích; event sourcing ở trang 125–128 và DataFrame ở trang 129–131 có bài riêng.
- *Designing Data-Intensive Applications*, 2nd ed., chương 3, PDF trang 108–112: phần mở đầu về graph, node/edge, property graph và Cypher. Bài này đặt graph lên bản đồ mô hình; cấu trúc RDF, SPARQL, Datalog và SQL đệ quy được giải thích ở bài graph riêng.
- Mô tả key-value ở đây là phần khái niệm để so sánh đường truy cập theo khóa; khả năng truy vấn/index cụ thể phải kiểm tra theo database sản phẩm.

Các ví dụ về hồ sơ, organization và query trong bài là minh họa, không phải benchmark của một hệ thống cụ thể. Chọn mô hình là quyết định dựa trên access pattern, tính đúng đắn và chi phí thay đổi dữ liệu; không có mô hình nào luôn nhanh hoặc luôn dễ bảo trì nhất.

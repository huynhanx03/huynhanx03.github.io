---
title: "Mô hình dữ liệu cho truy vấn phân tích"
category: "Database"
tags: ["database", "analytics", "data-warehouse", "data-modeling"]
description: "Theo một giao dịch bán hàng từ fact và dimension đến báo cáo để chọn đúng grain, tránh đếm trùng và hiểu rõ dữ liệu phân tích được tạo ra từ đâu."
updated: 2026-11-05
translationKey: "database/analytical-schemas-and-dataframes"
---

Một đơn có ba sản phẩm. Nếu báo cáo nói “có bao nhiêu đơn?” thì ta muốn đếm một hay ba? Câu trả lời phụ thuộc vào điều mỗi dòng dữ liệu đang đại diện. Trong hệ thống giao dịch, một bảng có thể giữ một dòng cho cả đơn và bảng khác giữ từng sản phẩm. Trong mô hình phân tích, ta thường đặt câu hỏi theo ngày, sản phẩm, khách hàng hoặc cửa hàng. Trước khi chọn cột hay viết `SUM`, cần quyết định một dòng trong dữ liệu phân tích là sự kiện nào.

Bài này dùng cùng một cửa hàng để đi từ câu hỏi đó đến fact table, dimension, star schema, snowflake schema, dữ liệu dẫn xuất và DataFrame. Mục tiêu không phải thuộc tên sơ đồ. Mục tiêu là biết một con số được tạo từ những dòng nào, có thể cộng ở đâu và còn giữ được lịch sử gì.

## Cùng một cửa hàng nhưng có hai loại workload

Một khách vừa đặt hàng thì ứng dụng cần tìm đúng sản phẩm, kiểm tra số lượng còn lại và ghi đơn. Một nhà phân tích lại muốn cộng doanh thu của nhiều năm theo cửa hàng, tháng và nhóm sản phẩm. Cả hai câu hỏi cùng dùng dữ liệu của cửa hàng, nhưng chúng tạo ra kiểu truy cập rất khác nhau.

| Đặc điểm thường gặp | OLTP — xử lý giao dịch | OLAP — xử lý phân tích |
| --- | --- | --- |
| Câu hỏi | Trạng thái hiện tại của một đơn là gì? | Điều gì đã xảy ra với doanh thu trong nhiều tháng? |
| Cách đọc | Tìm một hoặc vài dòng theo khóa | Quét nhiều dòng rồi nhóm hoặc tính tổng |
| Cách ghi | Nhiều thao tác nhỏ như tạo đơn, đổi trạng thái, trừ tồn | Nạp dữ liệu theo lô hoặc luồng để phân tích |
| Người dùng thường gặp | Backend phục vụ khách hoặc service khác | Analyst, data scientist hoặc tính năng analytics |

Các cột trong bảng mô tả xu hướng, không phải luật phân loại sản phẩm. OLTP thường phục vụ các thao tác ngắn, định trước trên trạng thái hiện tại. OLAP thường cần quét lịch sử và cho phép đặt câu hỏi mới bằng truy vấn tổng hợp. Một sản phẩm có thể hỗ trợ cả hai; điều cần biết là workload cụ thể đòi hỏi kiểu đọc, ghi và độ mới nào.

Nếu báo cáo quét hàng triệu dòng ngay trên database đang nhận đơn, nó có thể tranh CPU, bộ nhớ và I/O với request của khách. Doanh nghiệp còn có thể cần ghép dữ liệu từ nhiều hệ vận hành, trong khi schema và quyền truy cập của từng hệ được thiết kế cho ứng dụng riêng. Vì vậy, warehouse thường nhận bản sao đã trích xuất và chuẩn bị cho truy vấn phân tích. ETL biến đổi dữ liệu trước khi nạp; ELT nạp dữ liệu rồi biến đổi bên trong warehouse.

Data lake thường giữ các file ít bị ràng buộc vào một schema quan hệ chung, để nhóm phân tích chọn cách xử lý phù hợp. Đổi lại, mỗi consumer phải hiểu định dạng, chất lượng và ý nghĩa của dữ liệu. HTAP cố gắng phục vụ cả giao dịch lẫn phân tích trong một hệ thống, nhưng có thể vẫn dùng các thành phần nội bộ khác nhau; nó cũng không tự gom dữ liệu từ mọi nguồn thành một warehouse. Với bối cảnh chọn dịch vụ, cloud và ranh giới hệ thống, xem thêm [bài yêu cầu và thuộc tính chất lượng của backend](/vi/notes/system-design/backend-requirements-and-quality-attributes/).

## Bắt đầu bằng câu hỏi và grain của một dòng

Trong bảng giao dịch, `orders` có thể có một dòng cho mỗi đơn, còn `order_items` có một dòng cho mỗi sản phẩm trong đơn. Khi nối hai bảng, đơn có nhiều sản phẩm sẽ xuất hiện nhiều lần. Bài về aggregate đã theo dõi lỗi này ở SQL; ở đây ta dùng chính nguyên tắc đó để thiết kế mô hình phân tích.

Giả sử cửa hàng có các dòng bán sau. Tiền được ghi bằng cent để tránh lỗi làm tròn số thực; `$20.00` tương đương `2000` cent.

| Đơn | Ngày bán | Khách | Sản phẩm | Số lượng | Đơn giá lúc bán | Tiền dòng |
| --- | --- | --- | --- | ---: | ---: | ---: |
| O101 | 1/10 | C1 | A | 2 | $10.00 | $20.00 |
| O101 | 1/10 | C1 | B | 1 | $30.00 | $30.00 |
| O102 | 2/10 | C1 | A | 1 | $12.00 | $12.00 |
| O103 | 2/10 | C2 | B | 2 | $30.00 | $60.00 |

Hãy nói rõ **grain**: một dòng của tập dữ liệu này đại diện cho **một sản phẩm trong một đơn tại thời điểm bán**. Vì vậy O101 có hai dòng; `COUNT(*)` trên tập này đếm bốn dòng sản phẩm, không phải bốn đơn. Cột `order_id` lặp lại là điều đúng với grain đã chọn.

Một grain khác cũng có thể hợp lý. Nếu ta chỉ cần số tiền cuối cùng của từng đơn, có thể tạo tập dữ liệu với một dòng mỗi đơn: O101 là $50, O102 là $12, O103 là $60. Nhưng tập đó không còn cho biết O101 gồm sản phẩm A và B ra sao. Ta nên chọn grain từ các câu hỏi cần trả lời, rồi kiểm tra xem nguồn có đủ thông tin để tạo ra mỗi dòng không.

Đừng bắt đầu bằng “bảng này cần bao nhiêu cột?”. Hãy trả lời trước:

1. Một dòng đại diện cho đơn, dòng sản phẩm, lần thanh toán, lần hoàn hàng hay ảnh chụp tồn kho?
2. Sự kiện xảy ra lúc nào và dùng múi giờ nào để xếp vào ngày báo cáo?
3. Khóa nào xác định đúng một sự kiện ở grain đó?
4. Ta cần phân tích theo ai, cái gì, ở đâu, khi nào hoặc thuộc nhóm nào?
5. Những số nào được ghi nhận tại sự kiện, và những số nào phải tính từ các dòng khác?

Nếu hai người dùng cùng một bảng nhưng trả lời khác nhau cho câu đầu, họ có thể tính ra hai con số đều hợp cú pháp mà không hề cùng nghĩa.

## Fact table ghi sự kiện; dimension cho biết sự kiện diễn ra với ai và điều gì

**Fact table** giữ các sự kiện ở grain đã định. Một dòng bán sản phẩm có thể trỏ tới khách hàng, sản phẩm, ngày và cửa hàng, đồng thời giữ các số đo như số lượng và tiền bán. Các khóa ngoại nối sự kiện với những bảng mô tả.

**Dimension table** chứa phần mô tả giúp ta đặt câu hỏi theo nhóm: tên sản phẩm, thương hiệu, loại hàng, phân khúc khách hàng, khu vực cửa hàng hoặc thông tin ngày lễ. Một dòng `dim_product` có thể mô tả một loại sản phẩm; nhiều dòng bán cùng trỏ tới một dimension sản phẩm. Theo hướng fact-to-dimension, đó thường là quan hệ nhiều-một.

```mermaid
flowchart TB
    sales["fact_sales_line<br/>mỗi dòng = một sản phẩm trong một đơn<br/>order_id, quantity, net_cents"]
    date["dim_date<br/>ngày, tháng, quý, ngày lễ"]
    product["dim_product<br/>SKU, tên, thương hiệu, loại"]
    customer["dim_customer<br/>khách, phân khúc, khu vực"]
    store["dim_store<br/>cửa hàng, thành phố, diện tích"]
    sales -->|date_key| date
    sales -->|product_key| product
    sales -->|customer_key| customer
    sales -->|store_key| store
```

Với ví dụ trên, fact có bốn dòng ở grain “một order line”. `dim_product` có hai loại hàng A và B; các dòng bán nối tới dimension qua `product_key`. `dim_date` có thể giữ thứ trong tuần, tháng, quý và cờ ngày lễ. Vì thông tin ngày lễ nằm trong dimension, báo cáo không phải tự suy ra mọi thuộc tính lịch ở mỗi query.

Fact không nhất thiết chỉ chứa số. `order_id` có thể được giữ trong fact để truy về đơn gốc hoặc đếm đơn phân biệt, dù nó không phải dimension riêng. Fact thường giữ khóa ngoại và các thuộc tính nhận diện sự kiện cần thiết cùng các **measure** — số đo có ý nghĩa nghiệp vụ. `quantity`, `net_sales_cents` là measure; `product_key` là khóa để phân nhóm, không phải số đo doanh thu.

Fact table có thể rất rộng vì mỗi dòng giữ nhiều khóa và measure; dimension cũng có thể rộng vì lưu tên, phân loại và metadata hữu ích cho nhiều câu hỏi. Số cột cần thiết còn phụ thuộc loại truy vấn. Cách database đọc một vài cột trong bảng rộng là chủ đề của bài lưu trữ phân tích tiếp theo.

Một fact table thường ghi các sự kiện riêng lẻ vì như vậy còn linh hoạt khi cần hỏi một chiều phân tích mới. Đổi lại, lượng sự kiện tích lũy có thể rất lớn. Nếu chỉ lưu tổng tiền theo tháng, ta khó trả lời sau này đơn nào tạo ra tổng đó hoặc chương trình khuyến mãi nào tác động tới từng sản phẩm.

Mô hình theo chiều này thường được gọi là **star schema**: fact table ở giữa, dimension tables xung quanh. Các cạnh nối trông như các tia của ngôi sao. Nhiều query phân tích có thể bắt đầu ở fact, lọc hoặc nhóm theo dimension, rồi tổng hợp measure.

## Star và snowflake đổi độ lặp lấy số bước nối

Giả sử `dim_product` lưu SKU, tên sản phẩm, thương hiệu và loại hàng cùng một dòng. Báo cáo có thể nối fact tới `dim_product`, rồi nhóm theo thương hiệu hoặc loại hàng. Đây là cách bố trí dimension tương đối phẳng thường thấy trong star schema.

Trong **snowflake schema**, dimension được tách tiếp. `dim_product` có thể lưu khóa `brand_key` và `category_key`; thông tin thương hiệu nằm trong `dim_brand`, loại hàng nằm trong `dim_category`. Mỗi thương hiệu có một dòng thay vì lặp tên thương hiệu trên nhiều sản phẩm. Cách tách này chuẩn hóa thêm dimension, nhưng query cần nhiều lần join hơn và người viết phải hiểu quan hệ giữa các bảng.

| Câu hỏi thiết kế | Star | Snowflake |
| --- | --- | --- |
| Thông tin thương hiệu lưu ở đâu? | Ngay trên dimension sản phẩm | Ở bảng thương hiệu riêng, sản phẩm giữ khóa tham chiếu |
| Điều gì được ưu tiên? | Dễ đọc, ít bước join cho analyst | Giảm lặp và tách các nhóm mô tả dùng chung |
| Chi phí cần cân nhắc | Dimension có thể rộng và lặp thuộc tính | Thêm join và thêm quan hệ cần hiểu |

Không có kết luận “star luôn nhanh hơn” hay “snowflake luôn tiết kiệm hơn” cho mọi database. Star thường dễ dùng cho analyst; lợi ích thực tế còn phụ thuộc số dòng, query, optimizer và cách engine lưu trữ. Hãy chọn cấu trúc theo workload, khả năng duy trì chất lượng dimension và sự rõ ràng của các câu hỏi cần trả lời.

Một đơn có nhiều sản phẩm cũng cần được biểu diễn rõ. Với grain theo order line, cùng `order_id`, khách, cửa hàng và thời điểm xuất hiện trên nhiều dòng; mỗi dòng có sản phẩm và số lượng riêng. Nếu bảng fact lưu một dòng cho cả đơn mà vẫn cần phân tích theo sản phẩm, ta phải tách hoặc tính lại các số đo ở cấp sản phẩm. Không thể ghi một khóa sản phẩm duy nhất cho đơn nhiều sản phẩm rồi mong phân tích theo sản phẩm vẫn đúng.

## Chọn measure sao cho cộng lại vẫn giữ đúng ý nghĩa

Với bốn dòng mẫu, tổng tiền bán là:

~~~text
$20 + $30 + $12 + $60 = $122
~~~

Đây là tổng **doanh thu theo dòng sản phẩm**, với giả định bảng đã loại đơn bị hủy và tiền dòng đã áp dụng giảm giá theo quy tắc cửa hàng. `quantity` cộng lại thành 6 sản phẩm. Nhưng số dòng fact là 4, số đơn là 3, số khách là 2. Mỗi cách đếm trả lời một câu hỏi khác.

| Câu hỏi | Cách tính từ fact order line | Kết quả mẫu |
| --- | --- | ---: |
| Có bao nhiêu dòng sản phẩm được bán? | `COUNT(*)` | 4 |
| Có bao nhiêu đơn? | Đếm `order_id` phân biệt | 3 |
| Có bao nhiêu khách đã mua? | Đếm `customer_id` phân biệt | 2 |
| Tổng doanh thu theo dòng? | `SUM(net_sales_cents)` | $122.00 |
| Tổng số lượng sản phẩm? | `SUM(quantity)` | 6 |

Grain đổi khi ta gom dữ liệu. Đây là các tập dữ liệu khác nhau, dù đều được tạo từ bốn dòng bán trên:

| Tập dữ liệu | Một dòng đại diện cho | Số dòng trong ví dụ | Chi tiết còn lại |
| --- | --- | ---: | --- |
| `fact_sales_line` | Một dòng sản phẩm trong một đơn | 4 | Sản phẩm, số lượng và tiền dòng |
| `sales_by_order` | Một đơn hàng | 3 | Tổng theo đơn; không còn phân rã từng sản phẩm |
| `sales_by_date` | Một ngày bán của cửa hàng này | 2 | Tổng ngày và số đơn; không còn chi tiết đơn hoặc sản phẩm |

Mỗi lần gom nhóm sẽ bỏ đi những khác biệt không còn được biểu diễn bằng cột hoặc khóa. Sau khi bốn dòng đã thành hai tổng theo ngày, riêng bảng tổng hợp đó không thể cho biết sản phẩm nào tạo ra một phần doanh thu trong ngày.

Một số measure có thể cộng qua nhiều dimension. Tiền dòng có thể cộng theo sản phẩm, cửa hàng hoặc ngày nếu định nghĩa tiền nhất quán, mỗi fact xuất hiện đúng một lần và xử lý hoàn tiền rõ ràng. Các measure như số lượng cũng thường cộng được.

Nhưng không phải con số nào cũng cộng được. **Số khách duy nhất** trong hai ngày không thể luôn tính bằng cách cộng số khách duy nhất từng ngày: cùng C1 mua ở cả hai ngày, nên cộng 1 + 2 sẽ ra 3 dù toàn kỳ chỉ có hai khách. **Tỷ lệ** và **giá trị trung bình** cũng không nên cộng hoặc lấy trung bình đơn giản giữa nhóm nếu mỗi nhóm có kích thước khác nhau. Chúng cần được tính từ tử số và mẫu số đúng.

Ví dụ, giá trị trung bình mỗi đơn (*average order value*, AOV) không phải trung bình của bốn order line. Ta cần tổng doanh thu chia cho số đơn:

~~~text
Đúng: $122 / 3 đơn = $40.67 mỗi đơn (làm tròn đến cent)
Sai nếu lấy trung bình ngày: ($50 / 1 đơn + $72 / 2 đơn) / 2 = $43.00
~~~

Ở ngày đầu, O101 có doanh thu $50 và một đơn. Ngày sau có O102, O103 với tổng $72 và hai đơn, nên AOV ngày đó là $36. Trung bình không trọng số của $50 và $36 là $43. Nhưng toàn kỳ có một đơn ở ngày đầu và hai đơn ở ngày sau; phải cộng doanh thu rồi chia tổng số đơn, được khoảng $40.67. Nếu lưu AOV ngày để ghép thành AOV tháng, cần giữ cả doanh thu và số đơn ngày để cộng lại rồi chia, hoặc tính lại từ fact.

Số dư tồn kho minh họa một loại khác: có thể cộng số dư giữa các sản phẩm tại cùng một thời điểm, nhưng không thể cộng số dư của nhiều ngày liên tiếp để gọi đó là tồn kho trong kỳ. Đó là measure **semi-additive** — cộng được theo một số chiều nhưng không phải tất cả. Muốn hỏi “tồn kho cuối tháng”, phải chọn snapshot cuối kỳ theo quy tắc rõ ràng.

Trước khi đặt tên metric, hãy ghi định nghĩa của nó:

- **Grain nguồn:** một order line hay một order?
- **Phạm vi:** trạng thái nào được tính; đơn hủy, hoàn hàng, thuế, giảm giá xử lý ra sao?
- **Thời gian:** dùng lúc đặt, lúc thanh toán hay lúc giao; ngày theo múi giờ nào?
- **Tử số và mẫu số:** AOV là tổng net sales chia số order hợp lệ nào?
- **Thiếu dữ liệu:** `NULL`, chưa biết, chưa có bản ghi và số 0 có ý nghĩa giống nhau hay không?
- **Trùng lặp:** cùng một sự kiện có thể được nhập lại hay sửa lại không, và khóa nào nhận ra nó?

Hai dashboard cùng ghi “doanh thu tháng” nhưng khác phạm vi hoàn tiền, múi giờ hoặc trạng thái đơn thực ra đang trình bày hai metric khác nhau. Lưu một con số đã tính sẵn không lưu thay được định nghĩa mà người dùng kỳ vọng.

## Đừng nối các fact khác grain rồi cộng ngay

Dimension thường nối một fact về một dòng dimension phù hợp. Nhưng hai fact table có thể ghi ở các grain khác nhau. Giả sử `fact_order` có một dòng cho O101 với phí giao $5, còn `fact_sales_line` có hai dòng cho hai sản phẩm của O101. Nối chúng chỉ bằng `order_id` tạo ra hai dòng kết quả: phí giao $5 xuất hiện hai lần. Cộng phí giao sau phép nối sẽ báo $10 cho đơn đó.

Cách tránh không phải là thêm `DISTINCT` một cách máy móc. Ta phải biết mỗi bảng có grain nào. Nếu cần doanh thu sản phẩm và phí giao theo cửa hàng, hãy tổng hợp mỗi fact về grain dùng chung — chẳng hạn một dòng mỗi order — rồi mới nối; hoặc chỉ dùng fact phù hợp với metric. Khi một bảng chiều lịch sử có nhiều phiên bản cho cùng khách/sản phẩm, điều kiện join cũng phải chọn đúng một phiên bản theo thời điểm sự kiện. Join ra hai phiên bản sẽ nhân đôi fact giống như join nhầm cấp độ.

Nếu cần đếm khách duy nhất, `COUNT(DISTINCT customer_key)` có thể đúng cho một truy vấn cụ thể, nhưng nó không biến measure thành số có thể cộng từ các nhóm nhỏ. Hãy thiết kế phép tính ở cấp dữ liệu gốc hoặc giữ numerator/denominator đủ để tổng hợp lại đúng. Bài SQL aggregate giải thích chi tiết cách `JOIN` làm nhân dòng; nguyên tắc ở đây rộng hơn: **kiểm tra số dòng sau mỗi join so với grain mà metric cần**.

## Lịch sử phải trả lời “lúc đó” hay “bây giờ”

Fact thường ghi một sự kiện đã xảy ra: số lượng bán, giá đã tính, khách và thời điểm. Giá hiện tại trong danh mục sản phẩm không nhất thiết bằng giá khách đã trả. Vì vậy fact nên giữ measure tại thời điểm sự kiện cần phân tích, thay vì tính lại quá khứ từ một cột giá hiện tại đã đổi.

Dimension cũng có dữ liệu lịch sử. Hãy tưởng tượng sản phẩm A chuyển từ loại “đồ gia dụng” sang “quà tặng”. Nếu báo cáo doanh thu năm trước chạy theo phân loại hiện tại, toàn bộ lịch sử có thể chuyển nhóm. Có hai câu hỏi khác nhau:

- “Doanh thu của năm trước, phân loại theo danh mục hiện nay là gì?”
- “Doanh thu lúc bán, theo phân loại có hiệu lực lúc đó là gì?”

Một mô hình có thể chỉ giữ giá trị hiện tại; mô hình khác có thể giữ các phiên bản dimension kèm thời gian hiệu lực để fact trỏ tới phiên bản tại sự kiện. Khóa trong dimension có thể là khóa thay thế (*surrogate key*) do warehouse tạo, còn SKU hoặc mã khách hàng là khóa tự nhiên từ nguồn. Nếu sản phẩm có nhiều phiên bản lịch sử, mỗi phiên bản cần một định danh để fact chọn đúng bản. Điều quan trọng là chọn có chủ đích. Cũng cần quy tắc sửa sai: sự kiện đến muộn, hoàn tiền hoặc giao dịch bị nhập nhầm có thể làm thay đổi dữ liệu dẫn xuất.

Fact theo sự kiện thường giữ nhiều chi tiết và dễ tổng hợp lại theo câu hỏi mới, nhưng bảng ngày càng lớn. Bảng tổng hợp nhỏ hơn và trả lời một số query nhanh hơn, nhưng chỉ giữ grain và chiều đã chọn. Nếu sau này cần chiều dữ liệu không có trong bảng tổng hợp, ta phải quay về nguồn chi tiết hoặc không thể tạo lại câu trả lời.

## Denormalization để phục vụ workload phân tích

Hệ thống giao dịch thường chuẩn hóa dữ liệu để một sự thật có nơi cập nhật rõ ràng. Ví dụ, tên thương hiệu được lưu ở một bảng và sản phẩm trỏ tới bảng đó. Khi tên đổi, không phải sửa hàng nghìn dòng sản phẩm. Với query phân tích, các dimension được làm rộng hoặc phẳng hơn để báo cáo dễ đọc và giảm số bước nối.

**Denormalization** là lưu lặp hoặc tính trước một phần dữ liệu nhằm làm một nhóm truy vấn thuận tiện hơn. Star schema đã cho thấy một mức denormalization trong dimension; **one big table (OBT)** đi xa hơn khi chép thuộc tính dimension vào từng dòng fact, gần như lưu sẵn kết quả nối. OBT tốn thêm chỗ và thuộc tính có thể lặp lại rất nhiều, nhưng một số query dễ viết hơn và có thể cần ít join hơn.

Đó là lý do mô hình giao dịch và phân tích có thể chọn khác nhau. OLTP thường cần cả đọc lẫn cập nhật phản hồi tốt; lưu mỗi sự thật ở một nơi giúp tránh phối hợp nhiều bản sao mỗi lần ghi. Kho phân tích thường nạp theo lô và chủ yếu phục vụ query đọc, nên có thể chấp nhận thêm dung lượng để báo cáo ít bước nối hơn. JOIN của mô hình chuẩn hóa vẫn có thể ổn ở quy mô nhỏ đến vừa; khi dữ liệu và workload tăng, chi phí có thể đổi đáng kể. Đây là điểm cần đo trên engine và query thực tế, không phải kết luận rằng một star schema luôn nhanh hơn.

Trong kho dữ liệu, fact lịch sử thường ít đổi hơn bảng trạng thái giao dịch, nên một số chi phí nhất quán khi ghi lặp thuộc tính bớt cấp bách. Nhưng “lịch sử không đổi” chỉ là giả định thường gặp, không phải quy luật: giá trị sai có thể được sửa, giao dịch đến muộn, hoặc dimension cần phân loại lại. Khi dữ liệu gốc đổi, phải biết bảng dẫn xuất nào cần cập nhật hoặc dựng lại, và người đọc có thể nhìn thấy dữ liệu cũ trong bao lâu.

Hãy đánh giá thiết kế bằng workload: query nào chạy thường xuyên, cần những dimension nào, tổng lượng fact, tốc độ cập nhật, độ mới cần thiết và chi phí tính lại. Không có nghĩa là chuyển mọi bảng OLTP thành OBT, cũng không có nghĩa là warehouse phải giữ cùng schema chuẩn hóa như hệ giao dịch. Hai mô hình trả lời hai loại công việc khác nhau.

## Warehouse, dữ liệu dẫn xuất và nguồn sự thật

Kho dữ liệu phân tích thường nhận một bản sao dữ liệu từ các hệ thống vận hành, rồi biến đổi bản sao đó thành schema thuận tiện cho báo cáo. Vì vậy warehouse thường là **derived data system**: nó có thể được dựng từ một nguồn có thẩm quyền, dù trong thực tế nó rất quan trọng và được dùng mỗi ngày. “Dẫn xuất” nói dữ liệu đến từ đâu, không nói nó có ít giá trị hay không.

Tách kho phân tích khỏi database vận hành có thể tránh để query quét hàng triệu dòng làm ảnh hưởng request đặt hàng, đồng thời gom dữ liệu vốn nằm ở nhiều hệ thống. Bản sao thường được trích xuất, biến đổi rồi nạp vào warehouse — quy trình này được gọi là ETL; một số thiết kế nạp trước rồi biến đổi là ELT. Ở đây ta quan tâm schema và ý nghĩa của dữ liệu sau biến đổi, không đi vào cách vận hành pipeline.

Điều này tạo ra các câu hỏi phải trả lời rõ:

- Nguồn nào quyết định đơn, giá và trạng thái thanh toán chính thức?
- Warehouse cập nhật theo sự kiện hay theo lịch; số liệu chậm bao lâu thì chấp nhận được?
- Nếu một giao dịch nguồn được sửa, fact và metric nào phải sửa theo?
- Nếu mất bảng tổng hợp, đủ dữ liệu gốc và quy tắc để tạo lại không?
- Dashboard đang hiển thị đến thời điểm nào và dùng phiên bản định nghĩa metric nào?

Index, cache, bảng tổng hợp và materialized view đều có thể là dạng dữ liệu dẫn xuất. Chúng đổi thêm dung lượng và công sức cập nhật lấy tốc độ đọc hoặc cách nhìn tiện hơn. Bài này chỉ cần phân biệt nguồn có thẩm quyền với bản dẫn xuất; cách cập nhật tăng dần, làm mới view hay bắt kịp thay đổi sẽ được học riêng.

## DataFrame và ma trận là cách biểu diễn để biến đổi dữ liệu

Một **DataFrame** trông giống bảng: có dòng, cột và các phép chọn, lọc, nhóm, aggregate hoặc nối với một DataFrame khác. Các phép đó quen thuộc vì chúng gần với thao tác quan hệ, nhưng không có nghĩa mọi DataFrame API chỉ hỗ trợ những phép của database; nhiều thư viện có thêm phép biến đổi riêng. Khác biệt thường thấy là DataFrame được điều khiển qua chuỗi lệnh trong một API, còn SQL mô tả kết quả mong muốn và để database chọn cách thực hiện.

DataFrame là mô hình/API xử lý dữ liệu, tự nó không nói dữ liệu được lưu bền ở đâu, có transaction hay constraint nào, hoặc một bản sao đã cập nhật tới thời điểm nào. Nó có thể là bản làm việc được nạp từ database; cũng có hệ thực thi DataFrame riêng. Không nên suy ra mọi DataFrame nằm trong RAM hoặc mọi thao tác của nó chạy ngay lập tức: execution có thể eager hay lazy tùy hệ. Khi lấy dữ liệu ra khỏi database, ta phải tính cả lượng dữ liệu chuyển, bộ nhớ dùng, kiểu dữ liệu và những bảo đảm không còn do database thực hiện.

API trông giống nhau cũng không có nghĩa thứ tự và cách chạy giống nhau. DataFrame cục bộ thường có index và thứ tự hàng; DataFrame phân tán thường không giữ một thứ tự toàn cục mặc định. Nếu kết quả cần ổn định, hãy yêu cầu sort theo khóa rõ ràng thay vì dựa vào thứ tự tình cờ sau khi phân vùng hay shuffle. Pandas thường thực thi phép toán ngay khi gọi; Spark có thể thu thập các lời gọi thành query plan rồi tối ưu trước khi chạy. Khi chuyển code cục bộ sang engine phân tán, cần kiểm tra ordering, eager/lazy behavior, lượng dữ liệu kéo về client và nơi thật sự chạy từng phép toán.

Ma trận là một mảng số có hàng và cột. Có thể biến bảng đánh giá thành ma trận: mỗi hàng là khách, mỗi cột là sản phẩm, ô là điểm đánh giá. Bảng quan hệ lưu những cặp khách–sản phẩm đã có đánh giá; ma trận có thể có rất nhiều ô chưa có giá trị. “Chưa đánh giá” không tự động có nghĩa là điểm 0. Nếu điền 0 cho ô trống, ta đã thêm một giả định vào dữ liệu.

| Biểu diễn | Một dòng/cell nói điều gì? | Hợp với điều gì? | Câu hỏi cần giữ lại |
| --- | --- | --- | --- |
| Bảng quan hệ `(customer_id, product_id, rating)` | Một đánh giá của khách cho một sản phẩm | Ghi nhận cặp đã tồn tại, lọc và nhóm theo khóa/cột | Cặp chưa có dòng là chưa đánh giá hay không tồn tại? |
| Ma trận khách × sản phẩm | Một vị trí tương ứng một cặp khách–sản phẩm | Biến đổi số liệu để phép toán ma trận xử lý hàng/cột đồng loạt | Ô thiếu có ý nghĩa gì; ma trận lớn và thưa đến đâu? |
| DataFrame | Các dòng/cột cùng kiểu dữ liệu mà API xử lý | Khám phá và biến đổi dữ liệu theo chuỗi phép toán | DataFrame đang ở đâu, thực thi khi nào, và là bản sao đến thời điểm nào? |

Khi biến đổi một tập quan hệ thành ma trận, một giá trị danh mục mới có thể tạo thêm cột; một ma trận rộng có thể rất thưa vì phần lớn tổ hợp không có dữ liệu. Khi đó cách lưu và phép toán phù hợp khác với một bảng sự kiện thông thường. Ta không cần đi vào framework hay thuật toán mô hình để hiểu ranh giới này: câu hỏi là dữ liệu có cấu trúc nào được giữ lại, giá trị thiếu được hiểu ra sao và phép biến đổi có bảo toàn ý nghĩa metric không.

Với một tập danh mục nhỏ và đã biết trước, ta có thể tạo một cột chỉ báo cho mỗi giá trị. Ví dụ, các cột `comedy`, `drama` và `documentary` lần lượt nhận 1 khi phim thuộc thể loại đó, còn các cột khác nhận 0. Nếu một phim có nhiều thể loại, nhiều cột có thể cùng bằng 1; cách biểu diễn ấy thường được gọi chính xác hơn là *multi-hot*. Cách mã hóa này đổi danh mục thành các cột số, nhưng không tự làm cho dữ liệu thiếu thành số 0: “chưa biết thể loại” khác với “không thuộc thể loại này”. Khi tập giá trị thay đổi hoặc có giá trị lạ, schema và quy tắc xử lý cũng cần được xác định.

Không phải dữ liệu nhiều chiều nào cũng nên ép thành bảng hàng–cột thông thường. Database mảng chuyên biệt có thể lưu và truy vấn dữ liệu raster địa lý, ảnh y khoa hoặc ảnh thiên văn. Dữ liệu chuỗi thời gian như giá tài sản hay giao dịch cũng có hình dạng truy vấn và chiều thời gian riêng. Đây là các ví dụ về mô hình phù hợp với dạng dữ liệu; phần này không đi sâu vào cách triển khai từng hệ database.

## Kiểm tra một báo cáo trước khi tin con số

Giả sử dashboard ghi AOV của hai ngày là $50 và $36 rồi báo cáo tháng là $43. Hãy lần theo dữ liệu:

1. Grain fact là một dòng mỗi sản phẩm trong một đơn; có bốn dòng sản phẩm.
2. Tổng doanh thu là $122, còn số đơn là ba.
3. AOV tháng phải là $122 / 3 = $40.67, không phải trung bình đều hai AOV ngày.
4. Nếu nối thêm bảng order-grain có phí giao, phải tránh nhân phí giao theo số dòng sản phẩm.
5. Cần biết đơn hủy/hoàn tiền, múi giờ và độ mới của warehouse trước khi gọi $122 là “doanh thu tháng”.

Thử tự trả lời:

- Nếu một fact row đại diện cho một sản phẩm trong đơn, `COUNT(*)` đếm sản phẩm hay đơn? Đếm order line; để đếm đơn cần một phép tính phù hợp với `order_id` và định nghĩa đơn hợp lệ.
- Vì sao số khách duy nhất ngày 1 cộng số khách duy nhất ngày 2 không nhất thiết ra số khách duy nhất cả tuần? Một khách có thể xuất hiện ở cả hai ngày.
- Khi nào snowflake đáng cân nhắc hơn một dimension phẳng? Khi việc tách thuộc tính dùng chung và cập nhật/duy trì giá trị lặp có lợi hơn sự đơn giản mà star schema mang lại; hãy cân nhắc thêm join và workload.
- Báo cáo ba năm đang làm chậm thao tác đặt hàng. Vì sao có thể chuyển báo cáo sang warehouse, và đổi lại phải quản lý điều gì? Warehouse tách truy vấn quét lớn khỏi request giao dịch và có thể gom dữ liệu từ nhiều hệ; đổi lại, nhóm phải duy trì bản sao, quy trình ETL/ELT và thời điểm dữ liệu được cập nhật.
- Vì sao ma trận ô trống không nên mặc định điền 0? Vì “không có bản ghi” có thể nghĩa là chưa biết/chưa xảy ra, không phải một phép đo bằng 0.
- Bảng tổng hợp có đủ để trả lời một chiều mới không? Chỉ khi grain và các chiều cần thiết đã được giữ lại; nếu thiếu, phải quay về nguồn chi tiết.

Một schema phân tích tốt không bắt đầu từ sơ đồ ngôi sao. Nó bắt đầu từ lời định nghĩa có thể kiểm tra: một dòng là gì, measure nào được cộng, dimension nào mô tả sự kiện, lịch sử được hiểu theo thời điểm nào, và con số có thể dựng lại từ nguồn nào.

## Tài liệu đối chiếu

- Martin Kleppmann và Chris Riccomini, *Designing Data-Intensive Applications*, ấn bản 2: Chương 1, “Operational Versus Analytical Systems”, “Characterizing Transaction Processing and Analytics” và “Data Warehousing”, PDF pp.27–35, gồm Table 1-1 và Figure 1-1; Chương 3, “Stars and Snowflakes: Schemas for Analytics”, PDF pp.101–103; “DataFrames, Matrices, and Arrays” và phần tổng kết mô hình phân tích, PDF pp.129–132; Chương 11, “DataFrames”, PDF p.499. Phần về cách vận hành pipeline, ML, framework xử lý, data lake formats và event-broker pipeline nằm ngoài bài này.
- Ví dụ số học trong bài được tính từ bốn dòng mẫu, không phải kết quả query đã chạy trên một database cụ thể.

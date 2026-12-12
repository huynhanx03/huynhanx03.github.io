---
title: "Dữ liệu dẫn xuất trong database được giữ đúng thế nào?"
category: "Database"
tags: ["database", "materialized-views", "incremental-maintenance", "aggregates"]
description: "Theo dấu từng đơn hàng để hiểu database giữ view tổng hợp cập nhật ra sao, vì sao delete khó hơn insert và khi nào cần làm mới hoặc dựng lại từ dữ liệu gốc."
updated: 2026-10-27
translationKey: "database/materialized-views-and-incremental-maintenance"
---

Một trang báo cáo thường cần tổng doanh thu theo ngày. Nếu hàng triệu đơn hàng vẫn nằm trong bảng gốc, database có thể tính tổng mỗi lần người dùng mở trang. Cách đó luôn bắt đầu từ dữ liệu hiện tại, nhưng lặp lại nhiều phép tính. Ta có thể lưu sẵn kết quả để đọc nhanh hơn; đổi lại, mỗi thay đổi ở đơn hàng phải được phản ánh đúng vào kết quả đã lưu.

Bài này theo dõi một bảng tổng doanh thu khi đơn hàng được thêm, sửa, hủy hoặc xóa. Mục tiêu không chỉ là làm cho con số mới xuất hiện nhanh. Ta cần biết kết quả đó được tính từ dữ liệu nào, đến mốc thay đổi nào, và làm sao phát hiện nếu phép cập nhật bị mất hoặc áp dụng hai lần.

## Ba thứ có thể nhìn như kết quả của query

Giả sử bảng `orders` có một dòng cho mỗi đơn hàng. Ta muốn trả lời câu hỏi: “Mỗi ngày có bao nhiêu đơn đã thanh toán và tổng tiền là bao nhiêu?” Có ba cấu trúc dễ bị gọi chung là “view”, nhưng chúng lưu và cập nhật thông tin theo cách khác nhau.

| Cấu trúc | Thứ được giữ | Khi đọc | Khi dữ liệu gốc đổi |
| --- | --- | --- | --- |
| View thông thường | Định nghĩa query | Database đưa query định nghĩa vào quá trình lập kế hoạch với các bảng gốc | Lần đọc sau thấy dữ liệu gốc theo snapshot của query |
| Materialized view | Các dòng kết quả đã tính | Đọc kết quả đang được lưu | Cần cơ chế refresh hoặc cập nhật dẫn xuất |
| Index | Cấu trúc tìm đường tới dòng, sắp xếp hoặc tra cứu khóa | Database dùng cấu trúc để tìm dữ liệu gốc hiệu quả hơn | Database của engine thường duy trì index cùng thay đổi bảng theo bảo đảm của engine |

View thường giúp đặt tên và che bớt độ phức tạp của query; nó không mặc nhiên lưu kết quả. Materialized view là một bản dữ liệu dẫn xuất: đọc nhanh hơn khi query tốn kém và được lặp lại, nhưng chiếm dung lượng và tạo thêm việc lúc cập nhật. Index cũng là dữ liệu dẫn xuất, song mục đích chính là giúp truy cập bảng gốc qua một đường tìm kiếm khác. Một bảng tổng hợp theo ngày trả lời sẵn một câu hỏi; index không tự biến một query tổng hợp bất kỳ thành câu trả lời đã tính.

Đừng nhầm “định nghĩa kết quả” với “kết quả hiện đang đúng tới đâu”. Materialized view có thể đúng theo một ảnh chụp cũ mà vẫn chưa phản ánh các đơn hàng vừa commit. Khái niệm nguồn dữ liệu gốc và bản dẫn xuất, cùng cách đưa thay đổi sang bản dẫn xuất, đã được giới thiệu ở [bài CDC](/vi/notes/database/database-change-data-capture/).

Materialized view cũng không tự nói nguồn sự thật được lưu theo cách nào. Nguồn có thể là bảng cập nhật được hoặc một log sự kiện bất biến. Trong event sourcing, log sự kiện là nguồn sự thật và các materialized view có thể được tái tạo bằng cách phát lại lịch sử còn được giữ theo đúng thứ tự, miễn logic dẫn xuất cho cùng kết quả khi chạy lại. Với một bảng thông thường, trạng thái cũ có thể đã bị update hoặc delete. Vì thế, khả năng dựng lại view hiện tại không đồng nghĩa luôn có đủ lịch sử để dựng lại view “như nó từng trông thấy” ở một thời điểm cũ.

Thứ tự là một phần của phép tính, không chỉ là cách sắp hàng khi đọc. Một projection phải áp dụng các event theo thứ tự của log; nếu nó xử lý việc hủy trước việc tạo đơn, trạng thái dẫn xuất có thể sai. Hai projection có thể đang ở các vị trí khác nhau và vì thế có độ mới khác nhau. Nếu cần so sánh chúng như cùng một lát cắt lịch sử, ta còn phải biết mỗi view đã xử lý đến vị trí nào; “đúng thứ tự” không tự có nghĩa là “đã cập nhật tới cùng thời điểm”.

## Query nào tạo ra bảng tổng hợp?

Ta giả sử các đơn dùng cùng một loại tiền; nếu có nhiều tiền tệ thì cần nhóm theo tiền tệ hoặc quy định phép quy đổi và thời điểm tỷ giá. Ngoài ra, `order_day` đã là ngày nghiệp vụ, `amount_cents` không NULL và lưu số nguyên cent, còn `status` có thể là `pending`, `paid` hoặc `cancelled`. Mỗi dòng `orders` có `order_id` duy nhất.

~~~sql
SELECT order_day,
       COUNT(*) AS paid_order_count,
       SUM(amount_cents) AS paid_total_cents
FROM orders
WHERE status = 'paid'
GROUP BY order_day;
~~~

Query loại đơn chưa thanh toán, gom các dòng còn lại theo ngày, rồi tính số đơn và tổng tiền trong từng nhóm. Ta có thể lưu kết quả của query thành materialized view hoặc một bảng dẫn xuất do ứng dụng/database duy trì. SQL trên chỉ định nghĩa kết quả; nó chưa nói rằng mọi engine sẽ cập nhật kết quả theo từng dòng thay đổi.

Nếu báo cáo còn cần tổng theo cửa hàng, tiền tệ, sản phẩm hay vùng khách hàng, mỗi thuộc tính được thêm vào có thể tạo thêm nhóm hoặc chiều dữ liệu phải giữ. [Bài về mô hình phân tích và lưu trữ theo cột](/vi/notes/database/analytical-data-models-and-columnar-execution/) giải thích vì sao bảng tổng hợp và data cube làm một số truy vấn nhanh nhưng mất khả năng hỏi những câu không có trong các chiều đã lưu. Ở đây ta tập trung vào việc giữ một kết quả dẫn xuất khớp với bảng nguồn.

## Một insert dễ cộng; update và delete cần rút lại phần cũ

Trạng thái ban đầu của bảng:

| ID | Ngày | Trạng thái | Tiền, cent |
| --- | --- | --- | ---: |
| O1 | 2026-10-01 | paid | 1.000 |
| O2 | 2026-10-01 | paid | 2.500 |
| O3 | 2026-10-02 | pending | 800 |
| O4 | 2026-10-02 | paid | 600 |

Kết quả materialized ban đầu được tính lại từ các dòng `paid`:

| Ngày | Số đơn | Tổng tiền, cent | Trung bình, cent |
| --- | ---: | ---: | ---: |
| 2026-10-01 | 2 | 3.500 | 1.750 |
| 2026-10-02 | 1 | 600 | 600 |

Với một dòng mới, database có thể tính phần đóng góp của dòng đó. Nhưng với update, ta phải tính phần đóng góp cũ và mới; với delete, dòng không còn ở bảng để query lại giá trị cũ, nên hệ thống cần lấy bản cũ từ thao tác/log hoặc lưu đủ trạng thái để rút nó khỏi aggregate.

Trong ví dụ, phép cập nhật gia tăng (*incremental view maintenance*, viết tắt IVM) lưu trạng thái mỗi nhóm và áp dụng các delta có dấu:

| Thao tác trên nguồn | Delta của nhóm | Kết quả sau thao tác |
| --- | --- | --- |
| Thêm O5, ngày 1, `paid`, 500 cent | Ngày 1: số đơn +1, tổng +500 | Ngày 1: 3 đơn, 4.000 cent |
| Đổi O2 từ 2.500 thành 1.800 cent, vẫn `paid` | Ngày 1: số đơn 0, tổng −700 | Ngày 1: 3 đơn, 3.300 cent |
| Đổi O4 từ `paid` sang `cancelled` | Ngày 2: số đơn −1, tổng −600 | Không còn nhóm ngày 2 trong kết quả query này |
| Đổi O3 từ `pending` sang `paid` | Ngày 2: số đơn +1, tổng +800 | Ngày 2: 1 đơn, 800 cent |
| Xóa O5 đang `paid` | Ngày 1: số đơn −1, tổng −500 | Ngày 1: 2 đơn, 2.800 cent |

Mỗi dòng trong bảng là một thay đổi được xử lý sau dòng trước. Sau thao tác cuối, trung bình ngày 1 là 1.400 cent, tính từ 2.800 chia 2. Ta không cộng “mức trung bình của đơn mới” vào một mức trung bình đang có; trung bình phải được tính từ tổng và số lượng.

~~~mermaid
flowchart LR
  S["orders: dòng cũ và mới"] --> D["Tính delta có dấu"]
  D --> A["Cập nhật trạng thái nhóm theo ngày"]
  A --> V["Materialized result"]
  P["Vị trí CDC đã xử lý"] --> A
  A --> C["Lưu kết quả và checkpoint nhất quán"]
~~~

Số âm không có nghĩa là bảng kết quả chứa số đơn âm. Nó biểu diễn việc rút đóng góp cũ ra khỏi phép tính. Khi trạng thái sau cùng được lưu, số đếm và tổng tiền phải khớp với tập dòng hiện hành.

## Predicate, đổi nhóm và aggregate có thể đảo ngược hay không

Mỗi cập nhật logic có thể được xem là rút dòng cũ rồi thêm dòng mới. Chỉ có delta khác 0 nếu hai trạng thái đóng góp vào query khác nhau.

- `pending → paid`: dòng bắt đầu khớp với `WHERE status = 'paid'`, nên thêm một đơn và tiền của đơn vào nhóm mới.
- `paid → cancelled`: dòng thôi khớp điều kiện, nên rút một đơn cùng số tiền cũ khỏi nhóm.
- Sửa tiền của một đơn `paid`: số lượng không đổi; tổng đổi bằng `giá_mới − giá_cũ`.
- Đổi ngày của đơn `paid`: rút số tiền cũ khỏi ngày cũ, rồi thêm số tiền hiện tại vào ngày mới. Chỉ cộng vào ngày mới sẽ để lại doanh thu sai ở ngày cũ.
- Thay đổi một cột không ảnh hưởng filter, group key hay biểu thức aggregate có thể không làm đổi kết quả view.

Với `COUNT` và `SUM`, phần đóng góp của một dòng có thể cộng hoặc rút lại khá trực tiếp. Với `AVG`, trạng thái đủ dùng thường là tổng và số dòng; từ đó tính lại trung bình. Nếu tiền được lưu theo cent nguyên, trung bình có thể có phần lẻ của cent, nên kiểu số và quy tắc làm tròn cần được chọn rõ cho báo cáo.

`MIN` và `MAX` bộc lộ một giới hạn khác. Nếu đang giữ giá nhỏ nhất là 300 và dòng đó bị xóa, chỉ biết giá trị 300 là chưa đủ để biết giá tiếp theo là bao nhiêu. Ta cần giữ thêm tập giá trị, một cấu trúc phụ phù hợp, hoặc quét lại nhóm. `COUNT(DISTINCT customer_id)` cũng không thể giảm bộ đếm khi xóa một dòng nếu cùng khách hàng còn xuất hiện ở dòng khác; phải theo dõi số lần xuất hiện của từng giá trị hoặc dùng cách tính lại thích hợp.

Đây là lý do “mỗi insert cộng một” không đủ thành thuật toán duy trì view. Một giải pháp tổng quát phải định nghĩa cách xử lý insert, update và delete cho query cụ thể, gồm filter, join, nhóm, NULL, duplicate và kiểu dữ liệu. Không phải mọi query đều có cách tăng dần đơn giản hoặc rẻ hơn việc tính lại.

## Join cũng đổi kết quả khi một trong hai phía đổi

Giả sử view kết hợp `orders` với `customers` để tính doanh thu theo vùng của khách. Một order tạo ra một dòng joined cho vùng hiện tại của customer. Khi một order mới được thêm, nó đóng góp vào vùng của customer đang tương ứng. Khi xóa order, phải rút đúng joined row đó.

Khó hơn là khi vùng của customer đổi. Giả sử khách C1 có hai đơn đã thanh toán trị giá 100 và 50 cent, đều đang tính vào North. Khi `customers.region` của C1 đổi thành West, view phải rút 150 cent khỏi North và thêm 150 vào West. Chỉ sửa thuộc tính vùng trong bảng customer mà không sửa các đóng góp đã materialize sẽ để tổng ở North cao hơn thực tế và West thấp hơn thực tế.

Với hai bảng A và B được join, có thể hình dung một đợt thay đổi bằng signed delta:

~~~text
delta(join) = delta(A) join B_cũ
            + A_cũ join delta(B)
            + delta(A) join delta(B)
~~~

Biểu thức này tính cả trường hợp cả hai phía đổi trong cùng một lượt. Nếu xử lý tuần tự, engine có thể dùng trạng thái A/B tương ứng sau mỗi bước; nhưng các thay đổi phải tuân theo một thứ tự và transaction boundary nhất quán. SQL thường dùng bag semantics: nếu một dòng bên A khớp ba dòng bên B, kết quả join có ba dòng. Delta phải giữ đúng multiplicity ấy, không được coi kết quả như một tập không trùng.

Thay đổi một dimension theo thời gian còn đặt ra câu hỏi: doanh thu lịch sử dùng vùng hiện tại hay vùng tại thời điểm bán? Đó là hai định nghĩa khác nhau. Nếu cần phân tích theo vùng lúc giao dịch xảy ra, phải lưu phiên bản dimension hoặc vùng áp dụng trong dữ liệu giao dịch; dùng bản ghi customer hiện tại sẽ viết lại cách phân loại lịch sử mỗi lần vùng đổi.

## Đúng đến đâu khác với mới đến đâu

Một view có thể bị trễ nhưng vẫn đúng với mọi thay đổi đã xử lý. Ví dụ, bảng nguồn đã commit vị trí log 900 nhưng view mới xử lý tới vị trí 875. Nếu không mất log và worker tiếp tục, chênh lệch có thể giảm. Đây là độ mới (*freshness* hoặc timeliness), có thể đo bằng vị trí nguồn đã xử lý, thời gian trễ hoặc số thay đổi đang chờ.

View cũng có thể sai: worker bỏ mất một delta, tính sai tiền cũ khi update, áp dụng cùng một delta hai lần, hoặc join nhầm phiên bản customer. Đợi thêm không tự sửa các lỗi đó. Đây là vấn đề toàn vẹn (*integrity*); cần đối soát với dữ liệu gốc, phát hiện sai lệch và sửa hoặc dựng lại.

Nếu cập nhật view bất đồng bộ, một lệnh ghi vào `orders` thành công không nhất thiết làm kết quả view xuất hiện trước khi lệnh trả về. Ứng dụng cần biết mình đang dùng dữ liệu tới mốc nào. Nó có thể chấp nhận kết quả gần nhất, chờ view bắt kịp vị trí cần đọc, hoặc đọc trực tiếp bảng gốc cho yêu cầu cần read-your-write. Cách chọn phụ thuộc hợp đồng đọc của ứng dụng, không chỉ vào việc view có “real-time” trong tên sản phẩm.

Delta cũng phải được áp dụng an toàn khi worker lỗi. Nếu view đã cộng 500 cent nhưng checkpoint chưa được lưu, lần chạy lại có thể cộng 500 lần nữa. Nếu checkpoint tiến trước khi kết quả được lưu, một lần crash có thể làm mất delta. Vì vậy, cập nhật aggregate và tiến mốc đã xử lý cần có ranh giới commit/idempotency được định nghĩa rõ. [Bài CDC](/vi/notes/database/database-change-data-capture/) trình bày sâu hơn snapshot, vị trí log và replay khi lỗi.

## Tạo, công bố và dựng lại một view an toàn

Khi bắt đầu duy trì view mới, hệ thống cần khởi tạo nó từ dữ liệu hiện có rồi nối với các thay đổi phát sinh trong lúc khởi tạo. Một cách tổng quát là:

1. Chọn một snapshot nhất quán tại vị trí P của log thay đổi.
2. Tính view từ snapshot đó trong vùng chưa công bố.
3. Đọc và áp dụng các thay đổi sau P theo thứ tự, tránh khe hở và tránh tính trùng.
4. Kiểm tra khóa/nhóm, tổng kiểm tra hoặc các invariant phù hợp với định nghĩa view.
5. Chờ đến mốc cần thiết, rồi chuyển reader sang thế hệ kết quả mới bằng thao tác công bố nguyên tử mà engine hỗ trợ.
6. Giữ thế hệ cũ đủ lâu để rollback nếu kiểm tra sau công bố phát hiện vấn đề.

## Dựng lại toàn bộ là tạo một phiên bản dẫn xuất mới

Một full rebuild hữu ích khi thuật toán delta phức tạp, query định nghĩa vừa đổi hoặc ta cần kiểm tra lại kết quả từ đầu. Hãy đọc từ một snapshot nhất quán, tạo toàn bộ output vào thế hệ chưa công bố, rồi xác nhận job đã xử lý đủ input và các invariant đúng trước khi chuyển reader sang thế hệ mới. Nếu nguồn vẫn thay đổi trong lúc tính, cần ghép snapshot với vị trí log để bắt kịp thay đổi sau snapshot; chỉ “quét xong rồi bật output” có thể bỏ mất hoặc tính trùng giao dịch.

Vì thế, output đang được xây không nên ghi đè dần lên bản mà query production đang đọc. Giữ bản cũ cho đến khi bản mới hoàn tất cho phép quay lại kết quả trước nếu code mới tạo ra dữ liệu sai. Đây là khả năng phục hồi khỏi lỗi trong logic tạo **dữ liệu dẫn xuất**; nó không đảo ngược một lệnh đã ghi dữ liệu sai trực tiếp vào bảng nguồn. Engine và table format quyết định cách giữ nhiều thế hệ, lưu snapshot/time travel và đổi pointer nguyên tử; không suy ra chúng chỉ từ việc storage hỗ trợ object PUT.

Xem [bài CDC](/vi/notes/database/database-change-data-capture/) để theo dõi cách chọn snapshot, gắn vị trí log và replay phần thay đổi sau snapshot. Các chi tiết đó giúp tránh khe hở khi khởi tạo một view từ bảng đang tiếp tục nhận ghi.

Khi query định nghĩa thay đổi đáng kể, thuật toán delta có lỗi, log cần thiết đã hết hạn, hoặc đối soát phát hiện view bị hỏng, dựng lại từ trạng thái nguồn đáng tin cậy thường dễ kiểm chứng hơn là vá tiếp một trạng thái không còn biết đầy đủ lịch sử. Nếu nguồn chỉ còn trạng thái hiện tại, có thể tính lại view hiện tại; muốn tái tạo báo cáo “như đã biết tại thời điểm trước” thì cần lưu lịch sử/phiên bản đủ để trả lời câu hỏi đó. Một CDC log có retention hữu hạn không mặc nhiên là kho lịch sử vĩnh viễn.

Việc tạo index cũng cho một phép so sánh hữu ích: engine quét một snapshot nhất quán, tạo cấu trúc, bắt kịp các thay đổi phát sinh trong lúc xây dựng rồi duy trì nó cho các ghi tiếp theo. View dẫn xuất cần cùng tư duy về snapshot và catch-up, dù loại state và quy trình công bố cụ thể khác nhau.

## PostgreSQL 18: refresh toàn bộ không đồng nghĩa incremental

Trong PostgreSQL 18, materialized view lưu kết quả query và `REFRESH MATERIALIZED VIEW` thay thế nội dung đang có bằng kết quả chạy lại query định nghĩa. Theo tài liệu PostgreSQL, `CONCURRENTLY` cho phép các truy vấn `SELECT` tiếp tục đọc trong lúc refresh, nhưng yêu cầu materialized view đã có dữ liệu và có một unique index dùng các cột thường, bao phủ mọi dòng; index biểu thức hoặc index có `WHERE` không đáp ứng yêu cầu. Mỗi materialized view chỉ chạy một refresh tại một thời điểm. Đây là khác biệt về khả năng đọc trong lúc refresh, không phải bằng chứng rằng chỉ các dòng thay đổi được tính lại.

Tài liệu DDIA cũng phân biệt refresh định kỳ/toàn bộ với incremental view maintenance: nếu refresh phải xử lý lại toàn bộ dữ liệu trong khi chỉ một phần nhỏ thay đổi, nó có thể tốn kém và kết quả sẽ cũ cho đến lần chạy tiếp. Trigger tự viết có thể phù hợp với aggregate đơn giản, nhưng query nhiều join, filter hay aggregate khó duy trì đúng bằng các trigger rời rạc. IVM biểu diễn phép tính thành các operator có thể cập nhật theo delta; nó giảm phần phải tính lại khi query và engine hỗ trợ, nhưng vẫn phải giữ state, xử lý xóa/sửa, thứ tự, lỗi và chi phí ghi.

| Cách | Hợp khi | Cần chấp nhận |
| --- | --- | --- |
| Tính trực tiếp khi đọc | Query chưa quá đắt hoặc dữ liệu cần mới theo snapshot hiện tại | Mỗi lần đọc có thể làm lại nhiều phép tính |
| Refresh toàn bộ | Dữ liệu đổi ít, refresh có thể chạy theo lịch, cách tính lại đơn giản và dễ kiểm chứng | Công việc quét/tính lại, thời gian stale và tải đỉnh khi refresh |
| Incremental maintenance | View được đọc nhiều, dữ liệu đổi liên tục và delta có thể tính chính xác với chi phí hợp lý | State phụ, write amplification, logic update/delete/join, catch-up và phục hồi phức tạp hơn |

Chọn cách duy trì bằng workload và hợp đồng độ mới, không chọn chỉ vì chữ “incremental” nghe nhanh hơn. So sánh cả chi phí đọc, ghi, lưu state, rebuild, độ trễ, khả năng đối soát và mức phức tạp khi sửa query.

## Tự kiểm tra: khi dòng nhỏ nhất bị xóa

Một view đang giữ `MIN(amount_cents) = 300` cho một ngày. Đơn có giá 300 bị xóa; hệ thống chỉ lưu số nhỏ nhất hiện tại, không giữ các giá trị khác. Có thể cập nhật kết quả đúng bằng cách trừ 300 khỏi giá trị minimum không?

**Không.** Minimum không phải aggregate có phép rút đơn giản như SUM. Ta không biết giá trị kế tiếp là 450 hay 900 nếu không giữ thêm trạng thái hoặc xem lại các dòng còn lại. Có thể giữ cấu trúc nhiều giá trị theo nhóm và bỏ một lần xuất hiện, hoặc tính lại nhóm từ nguồn. Nếu chọn tính lại, phải bảo đảm nguồn được đọc từ snapshot phù hợp với các thay đổi đang áp dụng.

Tương tự, khi O2 đổi giá, hãy rút 2.500 rồi thêm 1.800; khi đổi ngày, rút khỏi ngày cũ và thêm vào ngày mới. Cách suy nghĩ theo “đóng góp cũ, đóng góp mới” giúp kiểm tra cả update, filter và join trước khi triển khai một thuật toán duy trì.

## Nguồn đọc

- *Designing Data-Intensive Applications*, bản 2, chương 4, “Materialized Views and Data Cubes”, PDF trang 167–169.
- Cùng sách, chương 3, “Event Sourcing and CQRS”, đặc biệt yêu cầu các materialized view xử lý event theo đúng thứ tự log, PDF trang 129.
- Cùng sách, chương 12, “Maintaining Materialized Views” và “Incremental View Maintenance”, PDF trang 540–541; “Table–Table Join (Materialized View Maintenance)”, PDF trang 548–549.
- Cùng sách, phần tóm tắt chương 12, PDF pp.553–554: database có thể dùng change log để dựng lại replica/view; chỉ giữ nội dung database, không đưa khôi phục state của stream framework vào bài.
- Cùng sách, chương 11, phần mở đầu về batch input bất biến và output dẫn xuất, PDF pp.475–476; “Serving Derived Data” và bulk loading database, PDF pp.503–505; Summary, PDF pp.505–506. Chỉ giữ cách rebuild/công bố dữ liệu dẫn xuất thuộc database.
- Cùng sách, chương 13, “Creating an Index”, PDF trang 572; “Timeliness and Integrity”, PDF trang 595–596; phần tổng kết về hệ thống nguồn và dữ liệu dẫn xuất, PDF trang 603.
- [PostgreSQL 18: Materialized Views](https://www.postgresql.org/docs/18/rules-materializedviews.html), [REFRESH MATERIALIZED VIEW](https://www.postgresql.org/docs/18/sql-refreshmaterializedview.html) và [Views and the Rule System](https://www.postgresql.org/docs/18/rules-views.html).

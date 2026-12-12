---
title: "Từ nghiệp vụ đến bảng, khóa và schema"
category: "Database"
description: "Theo một đơn hàng từ quy tắc nghiệp vụ đến quan hệ, khóa, phụ thuộc hàm, chuẩn hóa và các ràng buộc giúp database từ chối dữ liệu sai."
updated: 2026-10-27
translationKey: "database/relational-model-and-data-design"
---

Một đơn hàng có khách hàng, ngày đặt và nhiều dòng sản phẩm. Nếu ta lưu mọi thứ trong một bảng, tên khách hàng sẽ lặp lại theo từng dòng hàng; tên sản phẩm cũng lặp lại ở mọi đơn có sản phẩm đó. Lặp dữ liệu không chỉ tốn chỗ. Nó làm nảy sinh câu hỏi khó hơn: khi khách đổi tên, ta sửa những dòng nào để không còn hai câu trả lời khác nhau?

Thiết kế schema bắt đầu từ câu hỏi đó. Ta tìm ra những sự vật nghiệp vụ, xác định mỗi sự thật phụ thuộc vào sự vật nào, rồi đặt sự thật ấy vào đúng nơi. Khóa giúp nhận diện và nối chúng; ràng buộc giúp database chặn một số trạng thái không hợp lệ. Ví dụ xuyên suốt là cửa hàng có khách hàng, sản phẩm, đơn hàng và dòng hàng.

## Từ sự vật đến quan hệ

Trong mô hình quan hệ, một **relation** là tập các bộ giá trị (*tuples*) cùng tuân theo một cấu trúc thuộc tính. Ta thường hình dung relation như bảng: mỗi dòng là một bộ giá trị, mỗi cột là một thuộc tính có miền giá trị và kiểu dữ liệu xác định. Mô hình lý thuyết không gán thứ tự cho các dòng. Trong SQL, thứ tự kết quả cũng không được bảo đảm nếu câu truy vấn không yêu cầu `ORDER BY`.

SQL kế thừa nhiều ý tưởng của mô hình quan hệ, nhưng không đồng nhất hoàn toàn với phép toán trên tập hợp. Một bảng SQL có thể chứa hai dòng giống nhau nếu không có khóa hay ràng buộc nào ngăn việc đó; nhiều phép toán SQL cũng giữ số lần xuất hiện của dòng. Vì vậy, khi ta nói “bảng khách hàng”, cần nói thêm điều gì làm cho mỗi hàng trở thành một khách hàng duy nhất.

Trước khi viết DDL, hãy mô tả quy tắc cửa hàng bằng lời:

- Một khách hàng có thể chưa có đơn hoặc có nhiều đơn; mỗi đơn thuộc về đúng một khách hàng.
- Một đơn có ít nhất một dòng hàng theo quy tắc nghiệp vụ; mỗi dòng thuộc về một đơn và chỉ một sản phẩm.
- Một sản phẩm có thể chưa được bán hoặc xuất hiện trong nhiều dòng hàng.
- Cùng một sản phẩm có thể xuất hiện thành nhiều dòng trong một đơn nếu cửa hàng cho phép tách theo lô, mức giảm giá hoặc ghi chú giao hàng.

Sơ đồ cho thấy số lượng quan hệ mà ta muốn biểu diễn:

~~~mermaid
erDiagram
  CUSTOMERS ||--o{ ORDERS : places
  ORDERS ||--|{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : appears_in
~~~

Ký hiệu `||` nghĩa là đúng một; `o{` nghĩa là không hoặc nhiều; `|{` nghĩa là một hoặc nhiều. Đây là quy tắc nghiệp vụ của mô hình. Một khóa ngoại ở `order_items` có thể buộc mỗi dòng hàng trỏ tới một đơn, nhưng riêng nó không buộc mỗi đơn phải có ít nhất một dòng. Ta sẽ quay lại khác biệt đó khi chọn constraint.

Đơn hàng và sản phẩm có quan hệ nhiều-nhiều: mỗi đơn có thể gồm nhiều sản phẩm, và mỗi sản phẩm có thể xuất hiện trong nhiều đơn. Bảng `order_items` biến quan hệ này thành hai quan hệ một-nhiều. Bảng trung gian không phải chi tiết kỹ thuật tùy ý; số lượng, đơn giá đã chốt và số thứ tự dòng đều là sự thật về **lần sản phẩm được đặt trong một đơn cụ thể**.

### Quan hệ theo dõi là quan hệ nhiều-nhiều có hướng

Một ví dụ khác là quan hệ theo dõi người dùng. Một người có thể theo dõi nhiều người, và một người có thể được nhiều người theo dõi. Quan hệ này cũng cần bảng nối, nhưng nó **có hướng**: `follower_id` là người chủ động theo dõi; `followee_id` là người được theo dõi.

```sql
CREATE TABLE users (
    user_id BIGINT PRIMARY KEY
);

CREATE TABLE posts (
    post_id   BIGINT PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES users(user_id)
);

CREATE TABLE follows (
    follower_id BIGINT NOT NULL REFERENCES users(user_id),
    followee_id BIGINT NOT NULL REFERENCES users(user_id),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);
```

Trong ví dụ rút gọn này, `posts.sender_id` nối mỗi bài viết với người đăng; các cột nội dung và thời gian được lược đi để tập trung vào quan hệ. `(follower_id, followee_id)` là khóa ghép: nó ngăn lưu cùng một quan hệ theo dõi hai lần, nhưng `A → B` và `B → A` vẫn là hai quan hệ khác nhau. `CHECK` thể hiện giả định rằng người dùng không thể tự theo dõi mình; nếu sản phẩm cho phép điều đó, bỏ constraint này. Nếu cần lưu nhiều giai đoạn theo dõi rồi hủy theo thời gian, cặp người dùng không còn đủ để nhận diện mọi sự kiện lịch sử; mô hình phải giữ thêm thời điểm hoặc mã sự kiện.

## Bảng rộng làm lộ ra dữ liệu lặp

Giả sử mỗi dòng biểu diễn một sản phẩm trong một đơn. Ta bắt đầu với bảng rộng sau:

| order_id | line_no | customer_id | customer_name | product_id | product_name | placed_on | quantity | unit_price_at_purchase |
| --- | ---: | --- | --- | --- | --- | --- | ---: | ---: |
| 5001 | 1 | C17 | An | P8 | Cà phê | 2026-10-01 | 2 | 50.00 |
| 5001 | 2 | C17 | An | P3 | Trà | 2026-10-01 | 1 | 30.00 |
| 5002 | 1 | C17 | An | P8 | Cà phê | 2026-10-03 | 1 | 45.00 |

Đây là dữ liệu minh họa, với các giả định: một đơn có một khách hàng; mỗi dòng có số thứ tự riêng trong đơn; tên khách hàng và tên sản phẩm trong bảng đang được xem là thông tin hiện tại; `unit_price_at_purchase` là giá đã chốt tại thời điểm bán. Cùng sản phẩm P8 có thể có giá khác nhau ở hai đơn vì giá bán tại mỗi thời điểm không nhất thiết bằng giá hiện tại trong catalog.

Để theo dõi phần tách bảng sau đây, giả sử catalog hiện đang niêm yết P8 ở mức 60.00. Giá đó mô tả trạng thái hiện tại; hai dòng bán cũ vẫn giữ lần lượt 50.00 và 45.00.

Nếu cửa hàng đổi tên khách hàng C17 thành “An Nguyễn”, bảng rộng có ba chỗ cần sửa. Quên một chỗ làm cùng một `customer_id` xuất hiện với hai tên. Nhưng đó không có nghĩa lúc nào cũng phải xóa mọi bản ghi tên cũ: nếu hóa đơn cần giữ đúng tên in tại thời điểm mua, tên trên hóa đơn là **ảnh chụp lịch sử** thuộc về đơn, còn tên hiện tại là thuộc tính của khách hàng. Hai cột có thể giống nhau hôm nay nhưng trả lời hai câu hỏi khác nhau.

Ba kiểu **bất thường** (*anomalies*) cho thấy vì sao việc lặp làm schema khó giữ đúng:

- **Update anomaly:** đổi tên C17 đòi sửa nhiều dòng. Nếu một dòng bị bỏ sót, một mã khách có nhiều tên hiện tại.
- **Insertion anomaly:** cửa hàng muốn thêm sản phẩm P9 vào catalog nhưng chưa có đơn nào mua nó. Bảng này bắt ta tạo một dòng đơn giả, hoặc để thiếu các cột vốn thuộc khóa dòng hàng.
- **Deletion anomaly:** xóa dòng bán cuối cùng của P8 cũng xóa bản sao duy nhất của tên sản phẩm trong bảng. Việc xóa lịch sử giao dịch vô tình làm mất thông tin catalog.

Đây không phải ba lỗi rời rạc; chúng đều xuất phát từ việc một dòng đang đại diện cùng lúc cho sự thật về khách, đơn, sản phẩm và lần bán. Khi các sự thật có nơi riêng, ta có thể thêm sản phẩm chưa bán và xóa một đơn hàng mà không xóa định nghĩa sản phẩm.

## Phụ thuộc hàm giúp tìm đúng nơi lưu

Một **phụ thuộc hàm** `X → Y` phát biểu rằng trong mọi trạng thái dữ liệu hợp lệ, nếu hai dòng có cùng giá trị ở các cột `X` thì chúng cũng phải có cùng giá trị ở các cột `Y`. Đây là quy tắc về ý nghĩa dữ liệu, không phải điều ta kết luận chỉ vì vài dòng mẫu tình cờ giống nhau.

Theo các giả định của cửa hàng, ta có thể nêu:

| Phụ thuộc hàm | Ý nghĩa |
| --- | --- |
| `order_id → customer_id, placed_on` | Một đơn xác định khách đặt và ngày đặt. |
| `customer_id → customer_name, email` | Một mã khách hàng xác định thông tin hiện tại của khách. |
| `product_id → product_name, current_price` | Một mã sản phẩm xác định tên và giá catalog hiện tại. |
| `(order_id, line_no) → product_id, quantity, unit_price_at_purchase` | Một dòng trong đơn xác định sản phẩm, số lượng và giá đã chốt. |

Vì `customer_id` là khóa chính, nó xác định email hiện tại của đúng khách đó kể cả khi hai khách được phép dùng chung email. Điều kiện duy nhất mới cần thiết cho chiều ngược lại `email → customer_id`, tức để email cũng nhận diện được một khách hàng. Email có thể đổi theo thời gian hoặc chưa biết, nên chỉ coi nó là candidate key khi quy tắc nghiệp vụ yêu cầu không-null và duy nhất, và database bảo vệ quy tắc đó.

## Khóa nào nhận diện được một dòng?

Một **superkey** là một nhóm cột đủ để phân biệt mọi dòng hợp lệ trong bảng. Nó có thể chứa nhiều cột hơn cần thiết. Một **candidate key** là superkey tối thiểu: bỏ bất kỳ cột nào ra thì nó không còn nhận diện duy nhất. Từ các candidate key, ta chọn một làm **primary key**; các candidate key còn lại là khóa thay thế (*alternate keys*).

Với bảng rộng ở trên, nếu mỗi đơn đánh số dòng hàng từ 1 và không lặp `line_no`, cặp `(order_id, line_no)` là candidate key. `order_id` một mình không đủ vì một đơn có nhiều dòng; `line_no` một mình cũng không đủ vì nhiều đơn đều có dòng số 1.

Khóa có thể gồm một cột hoặc nhiều cột. Khóa ghép tự nhiên cho bảng nối khi ý nghĩa của dòng chính là một cặp, nhưng các bảng khác có thể cần một mã riêng để quan hệ không phải mang theo nhiều cột. Đây là lựa chọn thiết kế; mã riêng không tự làm cho các quy tắc nghiệp vụ khác trở nên duy nhất.

Ta cũng cần phân biệt hai cách chọn khóa:

- **Khóa tự nhiên** lấy từ dữ liệu nghiệp vụ, như mã sản phẩm do doanh nghiệp quản lý. Nó có ý nghĩa với người dùng nhưng có thể đổi hoặc tái sử dụng nếu quy trình cho phép.
- **Khóa thay thế** (*surrogate key*) là mã do hệ thống cấp, như `customer_id`. Nó ít mang ý nghĩa nghiệp vụ nên thường ổn định hơn, nhưng không thay thế ràng buộc cho những giá trị nghiệp vụ thực sự phải duy nhất.

Ví dụ, `customer_id` có thể là primary key còn `email` là candidate key thứ hai nếu email bắt buộc và duy nhất. Nếu dùng `customer_id` mà quên `UNIQUE(email)`, hai tài khoản vẫn có thể trùng email dù hệ thống không mong muốn điều đó. Ngược lại, nếu email được chia sẻ trong hộ gia đình, đặt `UNIQUE(email)` sẽ cấm một trạng thái hợp lệ.

## Tách bảng theo các phụ thuộc

Chuẩn hóa là cách sắp xếp quan hệ để mỗi sự thật được lưu ở nơi phù hợp với phụ thuộc của nó. Các dạng chuẩn giúp ta nhận ra một số cấu trúc lặp và bất thường; chúng không thay thế việc hiểu nghiệp vụ.

### 1NF: một giá trị theo miền đã chọn

Một dòng hàng có một `product_id`, một `quantity` và một `unit_price_at_purchase`. Ta không lưu danh sách sản phẩm kiểu `P8,P3,P2` trong một cột văn bản nếu cần lọc, nối, kiểm tra hoặc cập nhật từng sản phẩm độc lập.

“Nguyên tử” phụ thuộc vào cách ta coi giá trị và thao tác với nó. Một địa chỉ có thể được lưu thành một chuỗi nếu ứng dụng chỉ hiển thị nguyên địa chỉ; nếu cần lọc theo tỉnh, thành phố và mã bưu chính, ta có thể cần các thuộc tính riêng. Một cột JSON hay array có thể phù hợp khi nó thật sự là một giá trị tài liệu; nếu các phần tử bên trong có quan hệ, khóa và vòng đời riêng, gói chúng vào một ô sẽ làm các ràng buộc khó thể hiện hơn. Vì thế 1NF không đồng nghĩa với “cấm mọi JSON” hay “mỗi từ một cột”.

### 2NF: không phụ thuộc vào một phần của khóa ghép

Chính xác hơn, bảng đạt 2NF nếu đạt 1NF và mọi thuộc tính không thuộc bất kỳ candidate key nào (*non-prime attributes*) phụ thuộc đầy đủ vào từng candidate key, không chỉ vào một phần của khóa ghép. Theo bảng rộng, khóa là `(order_id, line_no)`, nhưng `placed_on` và `customer_id` chỉ phụ thuộc vào `order_id`. Khi cùng đơn có ba dòng, hai giá trị đó lặp ba lần. Thuộc tính không khóa đang phụ thuộc vào một phần của khóa ghép, nên thiết kế không đạt 2NF.

Ta chuyển thông tin của đơn sang `orders`; bảng dòng hàng giữ các thuộc tính phụ thuộc vào cả `(order_id, line_no)`. Nếu mọi candidate key của bảng chỉ có một cột, sẽ không có “một phần của khóa ghép” để tạo loại phụ thuộc này.

### 3NF: bỏ phụ thuộc bắc cầu qua thuộc tính không khóa

Trong bảng rộng, `order_id → customer_id`, rồi `customer_id → customer_name, email`. Vậy tên và email không phụ thuộc trực tiếp vào mã đơn như một sự thật riêng của đơn; chúng phụ thuộc vào khách hàng. Tương tự, `product_id → product_name, current_price`.

Ta chuyển thuộc tính khách hàng sang `customers`, thuộc tính catalog sang `products`. Chính xác hơn, với mỗi phụ thuộc hàm không tầm thường `X → A`, 3NF yêu cầu `X` là superkey hoặc `A` là thuộc tính khóa nguyên tố. Một cách nhớ thường dùng là: thuộc tính mô tả khách hàng nên phụ thuộc vào khóa khách hàng; thuộc tính mô tả sản phẩm nên phụ thuộc vào khóa sản phẩm; thuộc tính mô tả lần bán nên phụ thuộc vào khóa dòng hàng. Cách nhớ này giúp định hướng, còn khi có nhiều candidate key thì phải xét phụ thuộc hàm thực tế.

### BCNF: vế quyết định phải là superkey

BCNF chặt hơn 3NF. Trong phụ thuộc `X → Y`, `X` là vế quyết định (*determinant*): nó quyết định giá trị ở `Y`. Phụ thuộc này **không tầm thường** nếu `Y` chứa thuộc tính không có sẵn trong `X`; ví dụ `order_id → order_id` là tầm thường, còn `order_id → customer_id` thì không. Với mỗi phụ thuộc hàm không tầm thường, BCNF yêu cầu `X` phải là superkey. 3NF có một ngoại lệ: nếu vế phải là thuộc tính khóa nguyên tố (*prime attribute*, xuất hiện trong ít nhất một candidate key), phụ thuộc vẫn có thể được chấp nhận dù `X` không phải superkey. Nói gọn, 3NF cho phép ngoại lệ này; BCNF không cho phép.

Ví dụ phụ để thấy khác biệt: trong bảng phân công `(student, section, instructor)`, giả sử mỗi section chỉ có một instructor (`section → instructor`) và mỗi instructor chỉ phụ trách một section (`instructor → section`). Khi đó `(student, section)` và `(student, instructor)` đều là candidate key. Mọi thuộc tính đều là prime, nên các phụ thuộc giữa `section` và `instructor` thỏa 3NF theo ngoại lệ nhưng không thỏa BCNF vì `section` và `instructor` riêng lẻ chưa nhận diện một dòng ghi danh. BCNF có thể loại một số lặp còn được 3NF cho phép; phân rã cần kiểm tra tính không mất dữ liệu và việc có giữ được các phụ thuộc để kiểm tra hay không.

Với cửa hàng, cấu trúc đã tách có dạng sau. Riêng DDL này giả định tài khoản nào cũng phải có một email duy nhất và cửa hàng chỉ dùng một loại tiền với hai chữ số lẻ. Đây là cú pháp minh họa dùng các kiểu và constraint phổ biến; giới hạn kiểu và cách xử lý thời gian cần kiểm tra theo engine, phiên bản và nghiệp vụ thật.

Ta theo dõi lại đơn 5001, dòng 1. Trước khi tách bảng, tất cả thông tin nằm chung trên một dòng. Sau khi tách, cùng sự thật được lưu ở các bảng theo đúng đối tượng mà nó mô tả:

| Bảng sau khi tách | Dữ liệu tương ứng | Sự thật được lưu |
| --- | --- | --- |
| `customers` | `C17, An, ...` | Tên và email hiện tại của khách C17. |
| `products` | `P8, Cà phê, 60.00` | Tên và giá catalog hiện tại của P8. |
| `orders` | `5001, C17, 2026-10-01` | Đơn 5001 do C17 đặt vào ngày đó. |
| `order_items` | `5001, 1, P8, 2, 50.00` | Dòng 1 của đơn 5001 mua hai P8 với giá đã chốt 50.00 mỗi sản phẩm. |

Các bảng không lưu bốn bản sao của cùng một fact. Chúng nối nhau bằng khóa, còn `order_items` giữ thông tin chỉ đúng cho lần mua cụ thể.

```sql
CREATE TABLE customers (
    customer_id BIGINT PRIMARY KEY,
    email       VARCHAR(320) NOT NULL UNIQUE,
    name        VARCHAR(200) NOT NULL
);

CREATE TABLE products (
    product_id   BIGINT PRIMARY KEY,
    name         VARCHAR(200) NOT NULL,
    current_price DECIMAL(12, 2) NOT NULL CHECK (current_price >= 0)
);

CREATE TABLE orders (
    order_id    BIGINT PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(customer_id),
    placed_on   DATE NOT NULL
);

CREATE TABLE order_items (
    order_id              BIGINT NOT NULL REFERENCES orders(order_id),
    line_no               INTEGER NOT NULL CHECK (line_no > 0),
    product_id            BIGINT NOT NULL REFERENCES products(product_id),
    quantity              INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_at_purchase DECIMAL(12, 2) NOT NULL CHECK (unit_price_at_purchase >= 0),
    PRIMARY KEY (order_id, line_no)
);
```

Ở đây mỗi bảng có một primary key; `order_items` dùng khóa ghép vì số dòng chỉ có ý nghĩa trong phạm vi một đơn. Cột giá ở `products` là giá catalog hiện tại, còn cột giá ở `order_items` giữ thỏa thuận trong giao dịch lịch sử. Khi giá catalog đổi từ 50.00 thành 60.00, đơn cũ vẫn có thể giữ 50.00. Nếu người mua sửa số lượng hay cửa hàng hoàn tiền, đó là các sự kiện khác cần quy tắc nghiệp vụ riêng.

Nếu cửa hàng không cho phép một sản phẩm xuất hiện thành nhiều dòng trong cùng đơn, có thể thêm `UNIQUE (order_id, product_id)`. Nếu cửa hàng cho phép, không thêm constraint đó. Khóa phải diễn đạt điều cửa hàng thực sự hứa, chứ không chỉ làm ví dụ ngắn gọn hơn.

## Các constraint bảo vệ những điều khác nhau

Constraint nằm trong schema giúp mọi đường ghi dữ liệu cùng chịu một quy tắc: ứng dụng chính, script nhập dữ liệu và công cụ quản trị đều không thể âm thầm bỏ qua constraint đang được thực thi. Nhưng mỗi constraint chỉ bảo vệ đúng phần nó diễn đạt.

| Constraint | Điều nó bảo vệ trong ví dụ |
| --- | --- |
| `PRIMARY KEY (order_id, line_no)` | Mỗi số dòng trong một đơn xác định tối đa một dòng hàng; các cột khóa không được `NULL`. |
| `UNIQUE (email)` | Không có hai giá trị email không-null trùng nhau theo cách so sánh/collation của engine. |
| `FOREIGN KEY (customer_id) REFERENCES customers` | Mọi giá trị khách hàng có mặt trong đơn phải khớp một khách hàng tồn tại. |
| `NOT NULL` | Giá trị bắt buộc phải được cung cấp; nó không chứng minh giá trị đúng về nghiệp vụ. |
| `CHECK (quantity > 0)` | Số lượng của dòng được ghi phải lớn hơn 0. |

`CHECK (quantity > 0)` không thay thế `NOT NULL`: trong PostgreSQL và MySQL 8.4, nếu `quantity` là `NULL` thì biểu thức có thể cho kết quả unknown, và `CHECK` không coi unknown là false. Vì thế ví dụ cần cả hai: `quantity INTEGER NOT NULL CHECK (quantity > 0)`.

`UNIQUE` trên cột có thể `NULL` cũng không đồng nghĩa “chỉ được thiếu tối đa một lần”. PostgreSQL mặc định coi các `NULL` khác nhau trong unique constraint; MySQL 8.4 cho phép nhiều `NULL` trong unique index. PostgreSQL có tùy chọn `NULLS NOT DISTINCT`; nếu quy tắc thật là “email bắt buộc và duy nhất”, viết rõ `NOT NULL UNIQUE` để không dựa vào cách engine xử lý giá trị vắng mặt.

Đừng chỉ chạy `SELECT` để hỏi email đã tồn tại chưa rồi mới `INSERT`. Hai request có thể cùng đọc thấy email chưa có và cùng thử tạo tài khoản. Ràng buộc `UNIQUE` là nơi database phân xử cạnh tranh đó: tối đa một thao tác tạo được giá trị duy nhất; thao tác còn lại phải xử lý lỗi trùng khóa theo quy tắc nghiệp vụ. Kiểm tra ở ứng dụng hữu ích cho thông báo sớm, nhưng không thay thế constraint.

Khóa ngoại có thể gồm nhiều cột và bảo vệ cả khóa ghép, miễn là các cột tham chiếu khớp một khóa được chấp nhận ở bảng cha. Với khóa ngoại tùy chọn, `NULL` có thể làm dòng con không cần khớp dòng cha; nếu quan hệ là bắt buộc, thêm `NOT NULL`. Khi xóa khách hàng, có thể từ chối xóa (`RESTRICT`), xóa các dòng phụ thuộc (`CASCADE`) hoặc đặt tham chiếu thành `NULL` nếu cột cho phép. Chọn hành động theo ý nghĩa lịch sử: xóa khách hàng không nên vô tình xóa lịch sử mua hàng cần giữ.

Có khác biệt triển khai giữa engine. PostgreSQL không tự tạo index ở phía cột tham chiếu khi ta khai báo foreign key; index đó có thể cần cho việc kiểm tra/xóa/cập nhật hiệu quả. MySQL 8.4 với InnoDB yêu cầu index phù hợp và có thể tạo index ở bảng con nếu chưa có; các cột cha/con còn phải tương thích về kiểu, kích thước và dấu với kiểu số tương ứng. Hãy kiểm tra tài liệu của engine đích trước khi dựa vào hành vi cụ thể.

Foreign key ở `order_items` bảo đảm một dòng hàng có đơn cha. Nó không bảo đảm chiều ngược lại: mỗi đơn phải có ít nhất một dòng. `CHECK` thông thường được thiết kế để xét dòng đang được ghi, không phải tổng số dòng ở bảng khác. Nếu quy tắc đó bắt buộc, cần chọn một cơ chế có thể bảo vệ trạng thái qua các thao tác liên quan, chẳng hạn transaction có giao thức rõ, trigger phù hợp hoặc mô hình lưu trạng thái khác; chỉ kiểm tra ở một request trước khi ghi sẽ dễ có race giữa hai thao tác. Đây là ví dụ vì sao cần phân biệt tính hợp lệ của từng dòng với bất biến toàn quy trình.

Tương tự, database không tự biết `orders.total_amount` phải bằng tổng `quantity × unit_price_at_purchase`. Ta có thể không lưu tổng mà tính khi đọc; hoặc lưu để phục vụ một đường đọc đã xác định. Nếu lưu bản sao, phải cập nhật nó cùng transaction với các dòng hàng và có cách phát hiện/xây lại khi lệch. Đó là denormalization có chủ đích: đổi thêm chi phí đồng bộ lấy một thao tác đọc cụ thể, chứ không phải cách “chuẩn hóa kém” luôn sai.

## Chọn kiểu dữ liệu theo miền giá trị

Kiểu dữ liệu là lớp giới hạn đầu tiên cho miền giá trị, nhưng kiểu rộng không tự tạo ra quy tắc nghiệp vụ đầy đủ. `INTEGER` ngăn lưu văn bản tùy ý nhưng không ngăn `quantity = -3`; `CHECK` bổ sung điều kiện đó. Chọn kiểu dựa trên giá trị hợp lệ, miền tối đa dự kiến và phép toán cần thực hiện, không dựa vào một bộ dữ liệu mẫu nhỏ.

Với tiền, `DECIMAL`/`NUMERIC` lưu số thập phân chính xác theo độ chính xác và scale đã chọn; `FLOAT`/`DOUBLE` là số dấu phẩy động gần đúng. Đơn giá `DECIMAL(12,2)` trong ví dụ chỉ hợp lệ nếu số chữ số và hai chữ số lẻ phù hợp tiền tệ, giới hạn giá và quy tắc làm tròn của cửa hàng. Nếu nhiều loại tiền hoặc tiền tệ có số chữ số lẻ khác nhau, phải lưu mã tiền tệ và quy tắc lượng tử hóa phù hợp thay vì giả định mọi số tiền đều có cùng scale.

Với thời gian, trước hết hỏi dữ liệu là **ngày lịch**, **thời điểm tuyệt đối**, hay **giờ địa phương theo lịch**. Chúng không phải cùng một miền. `DATE` hợp lý cho ngày đặt nếu ví dụ chỉ cần ngày. Còn thời điểm cần chọn cách lưu múi giờ rõ ràng. PostgreSQL phân biệt `timestamp without time zone` với `timestamp with time zone`; kiểu có múi giờ chuẩn hóa thời điểm về UTC khi lưu nhưng không giữ tên múi giờ ban đầu. Trong MySQL 8.4, `TIMESTAMP` chuyển giá trị từ múi giờ của connection sang UTC khi lưu rồi đổi lại khi đọc; `DATETIME` không thực hiện chuyển đổi đó. Hai hệ vì vậy không dùng cùng semantics cho một khai báo có tên `TIMESTAMP`.

`NULL` cũng cần một nghĩa thống nhất: chưa biết, chưa được cung cấp hay không áp dụng. Nếu một cột dùng `NULL` cho cả ba tình huống, query và constraint khó phân biệt chúng. Không thay `NULL` bằng `0`, chuỗi rỗng hay một ngày giả nếu giá trị đó có thể là dữ liệu thật; hãy mô hình hóa trạng thái nghiệp vụ nếu các trường hợp vắng mặt cần được phân biệt.

## Schema là hợp đồng dữ liệu

Schema quy định dữ liệu nào có thể tồn tại và các bảng nối với nhau ra sao. Đó là hợp đồng giữa database, ứng dụng đang chạy và các công cụ ghi dữ liệu. Khi thêm cột hoặc đổi constraint, có thể một phiên bản ứng dụng cũ và một phiên bản mới cùng hoạt động trong lúc triển khai. Thay đổi vì vậy cần một bước chuyển tương thích: thêm cấu trúc mới, chuyển dần nơi đọc/ghi, điền dữ liệu cũ nếu cần, rồi mới bỏ cấu trúc cũ. Bài về migration sẽ theo dõi kỹ trình tự này; ở đây chỉ cần nhớ rằng một DDL chạy thành công chưa chứng minh mọi phiên bản ứng dụng đều tương thích.

## “Schema” có hai cách dùng thường gặp

Trong thiết kế, schema thường có nghĩa là hình dạng và quy tắc của dữ liệu: bảng nào tồn tại, cột nào có kiểu gì, khóa và constraint nào áp dụng. Trong PostgreSQL, từ `schema` còn chỉ một namespace bên trong một database, như `public`, dùng để nhóm và phân giải tên đối tượng. Khi đọc lệnh như `public.orders`, chữ `public` là namespace; nó không phải toàn bộ mô hình dữ liệu của cửa hàng.

ORM có thể ánh xạ đối tượng ứng dụng sang bảng và giảm việc viết lặp. Nhưng một object graph có thể trông như một cây trong code trong khi dữ liệu quan hệ được tách thành nhiều bảng; ORM không xóa đi các quyết định về khóa, quan hệ hay transaction. Nếu mỗi object kéo theo một query riêng, ta có thể tạo ra N+1 queries; nếu nhúng danh sách không giới hạn vào một trường, việc cập nhật và kiểm soát tính toàn vẹn cũng khó hơn. Đây là vấn đề mapping giữa hai mô hình, không phải bằng chứng rằng mô hình quan hệ “không linh hoạt”.

## Tự kiểm tra thiết kế

Giả sử một cửa hàng đổi tên sản phẩm từ “Cà phê rang” thành “Cà phê rang xay”, tăng giá catalog lên 60.00, nhưng đơn 5001 đã bán với giá 50.00. Sau khi tách bảng, ta cập nhật `products.name` và `products.current_price`. `order_items.unit_price_at_purchase` của đơn 5001 vẫn là 50.00 vì nó mô tả sự kiện cũ. Nếu hóa đơn phải giữ nguyên cả tên sản phẩm như lúc bán, hãy lưu thêm tên snapshot trên dòng hàng; không dùng tên catalog hiện tại để tái tạo một chứng từ lịch sử.

**Vì sao `order_id` không thể là khóa chính của `order_items`?** Vì một đơn có thể có nhiều dòng hàng. Theo giả định đang dùng, cặp `(order_id, line_no)` mới nhận diện một dòng; nếu số dòng không phải quy tắc ổn định, có thể dùng `order_item_id` riêng và thêm constraint nghiệp vụ cần thiết.

**Nếu chỉ đặt `CHECK (quantity > 0)`, có chắc số lượng luôn được cung cấp không?** Không. `NULL` không làm biểu thức trở thành `FALSE` theo quy tắc `CHECK` của các hệ đang xét. Cột bắt buộc cần `NOT NULL` riêng.

**`FOREIGN KEY` có bắt mỗi đơn phải có dòng hàng không?** Không. Nó bảo vệ chiều tham chiếu từ dòng hàng đến đơn; nó không yêu cầu mỗi đơn cha phải có bản ghi con. Muốn giữ quy tắc “đơn đã tạo phải có ít nhất một dòng”, phải thiết kế cơ chế kiểm tra cả quy trình ghi.

**Chuẩn hóa có nghĩa là không bao giờ được lưu trùng dữ liệu?** Không. Ta bắt đầu bằng việc đặt mỗi sự thật vào nơi phụ thuộc đúng; sau đó có thể lưu bản sao để cải thiện một đường đọc đã đo được. Bản sao cần nguồn sự thật, cách đồng bộ và cách đối soát rõ ràng.

**Thêm một cột vào schema có thể chỉ cần chạy `ALTER TABLE` không?** Không thể kết luận chỉ từ DDL. Hãy kiểm tra ứng dụng cũ có bỏ qua cột mới được không, ứng dụng mới có chạy khi cột chưa được điền không, và dữ liệu cũ được backfill ở bước nào. Thay đổi schema là một chuyển đổi phối hợp giữa dữ liệu và các phiên bản ứng dụng.

### Nguồn và phạm vi

- *Designing Data-Intensive Applications*, 2nd ed., chương 2, “Representing Users, Posts, and Follows”, PDF trang 58: users/posts/follows và quan hệ theo dõi có hướng; chương 3, PDF trang 91–101: relation/document, object-relational mismatch, chuẩn hóa/denormalization, joins và quan hệ một-nhiều/nhiều-nhiều; trang 104–107: cách mô hình dữ liệu và schema thay đổi theo nhu cầu đọc/ghi.
- *High Performance MySQL*, chương 4, PDF trang 145–160 và 163–168: chọn kiểu theo workload, NULL, dữ liệu lặp, đánh đổi normalized/denormalized. Các chi tiết phụ thuộc MySQL được kiểm tra lại bằng tài liệu 8.4.
- *PostgreSQL 14 Internals*, phần Data Organization, PDF trang 24–28 và phần Consistency, trang 46: database/schema namespace, catalog và phạm vi integrity constraints so với consistency nghiệp vụ.
- [PostgreSQL 18: constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [data types](https://www.postgresql.org/docs/18/datatype.html) và [date/time types](https://www.postgresql.org/docs/18/datatype-datetime.html).
- [MySQL 8.4: constraints](https://dev.mysql.com/doc/refman/8.4/en/create-table.html), [foreign keys](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html), [CHECK](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html), [data types](https://dev.mysql.com/doc/refman/8.4/en/data-types.html), [exact DECIMAL](https://dev.mysql.com/doc/refman/8.4/en/fixed-point-types.html), [approximate floating-point](https://dev.mysql.com/doc/refman/8.4/en/floating-point-types.html) và [DATE/DATETIME/TIMESTAMP](https://dev.mysql.com/doc/refman/8.4/en/datetime.html).

Các dạng chuẩn, thuật ngữ candidate key và ví dụ `section`/`instructor` ở trên là phần nền thiết kế quan hệ được giải thích thêm để làm rõ mô hình; DDIA cung cấp bối cảnh về normalized data, denormalization, joins và quan hệ, không phải một giáo trình đầy đủ về toàn bộ lý thuyết chuẩn hóa. Bài này giữ phần đó trong phạm vi database; phần mapping document/relational và chi tiết JOIN sẽ được nối tiếp ở các bài riêng.

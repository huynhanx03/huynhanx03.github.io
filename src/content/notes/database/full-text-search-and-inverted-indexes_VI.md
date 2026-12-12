---
title: "Index tìm từ trong văn bản hoạt động thế nào?"
category: "Database"
tags: ["database", "index", "full-text-search", "inverted-index"]
description: "Theo ba mô tả sản phẩm để hiểu term, postings list, truy vấn AND/cụm từ, trigram, typo và cách index văn bản được duy trì."
updated: 2026-10-27
translationKey: "database/full-text-search-and-inverted-indexes"
---

Tìm chính xác mã đơn hàng A1024 là một câu hỏi khác với tìm sản phẩm có cả từ “red” lẫn “apple”. Câu thứ nhất hỏi một khóa có bằng một giá trị không. Câu thứ hai hỏi một từ có thể nằm ở đâu đó trong nhiều đoạn văn, có thể có dạng từ khác, và có thể cần xuất hiện đúng thứ tự thành một cụm.

Nếu quét lại từng mô tả cho mỗi lần tìm, độ trễ tăng theo toàn bộ khối văn bản. Full-text search xử lý văn bản trước, lập danh sách từ nào xuất hiện trong tài liệu nào, rồi dùng danh sách đó để tạo tập kết quả ứng viên. Bài này dựng index từ ba mô tả, tự tính phép giao danh sách, sau đó phân biệt tìm cụm từ, tìm chuỗi con, sửa lỗi gõ và xếp hạng.

## B-tree ghép cột không phải index nhiều chiều

Một B-tree sắp khóa theo thứ tự từ trái sang phải. Với index (last_name, first_name), các dòng có cùng họ nằm gần nhau; có thể tìm theo họ hoặc theo cả họ và tên. Nhưng nếu chỉ có first_name, các giá trị đó không tạo thành một khoảng liên tục trong thứ tự của index.

Hãy tưởng tượng danh bạ được xếp theo họ trước, tên sau:

~~~text
Adams, Linh
Adams, Nam
Brown, An
Brown, Vy
Chen, An
Chen, Linh
~~~

Tìm tất cả người họ Brown là một vùng liên tục. Tìm tất cả người tên An nằm rải rác giữa các họ. Thứ tự (first_name, last_name) có thể hợp với câu hỏi ngược lại, nhưng cũng không tự phục vụ mọi tổ hợp điều kiện. Composite B-tree hữu ích vì thứ tự của nó; nó không biến mỗi cột thành một trục tìm kiếm độc lập.

Truy vấn địa lý cho thấy điểm đó rõ hơn. Nếu người dùng mở một hình chữ nhật trên bản đồ, ta cần tìm điểm thỏa **cả** khoảng latitude lẫn khoảng longitude:

~~~sql
SELECT *
FROM restaurants
WHERE latitude  BETWEEN 51.4946 AND 51.5079
  AND longitude BETWEEN -0.1162 AND -0.1004;
~~~

B-tree ghép (latitude, longitude) có thể đi tới khoảng latitude, nhưng trong khoảng đó vẫn phải xét longitude; đảo thứ tự thì lại ưu tiên longitude. Nó không chia không gian thành các vùng hai chiều theo cách truy vấn hình chữ nhật mong muốn.

**Multidimensional index** tổ chức không gian thay vì nối các giá trị thành một khóa từ điển. Một R-tree có thể lưu mỗi nhóm điểm/hình học cùng với hình chữ nhật bao quanh chúng. Nếu hình chữ nhật query không giao với vùng bao của một nhánh, có thể bỏ cả nhánh. Nếu có giao, ta đi sâu hơn và lấy các điểm có khả năng phù hợp. Với hình học phức tạp, vùng bao có thể đưa ra ứng viên dương tính giả; database kiểm tra lại hình dạng thật trước khi trả kết quả. Space-filling curve cũng có thể ánh xạ nhiều tọa độ thành một số để dùng cấu trúc một chiều, nhưng cách ánh xạ ấy phải giữ đủ tính cục bộ cần cho truy vấn.

R-tree, BKD-tree, grid và space-filling curve là các lựa chọn theo loại dữ liệu và workload. Ý chính ở đây là index không gian biết đến nhiều chiều cùng lúc. Full-text search cũng có rất nhiều “chiều”, nhưng mỗi chiều của nó là một term trong văn bản.

## Chuẩn bị tài liệu trước khi tìm

Một **document** là đơn vị người dùng muốn tìm: trang, email, ghi chú hay mô tả sản phẩm. Document có thể là một cột, hoặc được ghép từ tiêu đề, nhãn và nội dung ở nhiều trường. Index lưu mối liên hệ giữa các term và ID document; khi cần hiển thị, hệ thống lấy lại văn bản gốc và metadata.

Trước khi lập index, văn bản thường đi qua các bước:

1. **Tokenization:** tách chuỗi thành token và nhận diện số, từ, địa chỉ email hoặc kiểu token khác.
2. **Normalization:** chuẩn hóa hoa/thường, dấu câu hoặc những dạng cần coi là cùng một từ.
3. **Stemming/lemmatization và dictionary:** có thể đưa “apples” về “apple”, ánh xạ từ đồng nghĩa hoặc giữ dạng theo quy tắc ngôn ngữ.
4. **Stop words:** có thể bỏ các từ quá phổ biến như “the” nếu chúng không giúp phân biệt kết quả.
5. **Positions/fields:** nếu cần tìm cụm từ hoặc ưu tiên từ trong tiêu đề, giữ vị trí và nguồn trường của từ.

Token là mảnh văn bản ban đầu; **term/lexeme** là dạng đã được chuẩn hóa để lập chỉ mục. Hai từ nhìn khác nhau có thể thành cùng một term. Điều này mở rộng khả năng tìm, nhưng cấu hình không đúng cũng có thể nhập nhằng: một từ đa nghĩa, dấu tiếng Việt, tên riêng hoặc từ ghép có thể bị tách sai. Với tiếng Việt, khoảng trắng thường ngăn âm tiết chứ không phải lúc nào cũng đánh dấu ranh giới từ ghép; tokenizer theo khoảng trắng đơn giản có thể không đủ. Đổi analyzer, stop-word list hoặc quy tắc chuẩn hóa cũng có thể làm thay đổi tập match, nên index phải được dựng lại hoặc cập nhật theo cấu hình mới.

Full-text search vì vậy không phải “tìm chuỗi con ở bất cứ đâu”. Nó tìm trên cách hệ thống hiểu và chuẩn hóa từ. Tìm đúng substring, tìm từ đã stemming và tìm từ gần đúng là những câu hỏi khác nhau.

## Inverted index đảo chiều từ từ sang tài liệu

Nếu quét tài liệu theo từng dòng, database lần lượt hỏi “tài liệu này có red không? còn apple thì sao?”. **Inverted index** đảo hướng tra cứu: từ một term đi thẳng tới những document ID có term ấy.

~~~text
Term dictionary
  apple  → postings: [D1, D2, D3]
  fresh  → postings: [D2, D3]
  red    → postings: [D1, D3]
~~~

**Postings list** là danh sách ID tài liệu chứa term. Có thể mở rộng mỗi mục để lưu vị trí từ, số lần xuất hiện, trường nguồn hoặc metadata phục vụ xếp hạng. Nếu ID tăng dần, danh sách được sắp thứ tự, nên có thể giao hai danh sách bằng cách so sánh chúng lần lượt thay vì quét lại văn bản gốc. Với ID tuần tự, một bitmap cũng có thể biểu diễn membership; phép AND/OR trên bitmap là một cách kết hợp điều kiện.

~~~mermaid
flowchart LR
  T["Term dictionary"] --> A["apple → D1, D2, D3"]
  T --> R["red → D1, D3"]
  A --> I["Giao postings: D1, D3"]
  R --> I
  I --> V["Kiểm tra vị trí nếu là phrase"]
  V --> S["Xếp hạng ứng viên phù hợp"]
~~~

Index tăng kích thước theo số term, posting, vị trí và trường cần giữ. Bỏ vị trí có thể tiết kiệm dung lượng nhưng làm truy vấn cụm từ khó hoặc không thể thực hiện từ index. Giữ nhiều metadata hơn giúp tìm và xếp hạng tốt hơn, đổi lại cần ghi, nén, đọc và duy trì nhiều byte hơn.

## Tự dựng index từ ba mô tả sản phẩm

Giả sử có ba mô tả. Để nhìn được thứ tự, ta giữ vị trí của lexeme; trong ví dụ này “apples” được chuẩn hóa thành “apple”:

| ID | Mô tả | Term sau khi chuẩn hóa và vị trí |
| --- | --- | --- |
| D1 | Red apple box | red@1, apple@2, box@3 |
| D2 | Fresh green apples | fresh@1, green@2, apple@3 |
| D3 | Red, fresh apples | red@1, fresh@2, apple@3 |

Inverted index thu được:

| Term | Postings list |
| --- | --- |
| apple | D1@2, D2@3, D3@3 |
| box | D1@3 |
| fresh | D2@1, D3@2 |
| green | D2@2 |
| red | D1@1, D3@1 |

ID và vị trí chỉ là dữ liệu ví dụ. Với một ngôn ngữ thật, analyzer có thể tách hoặc chuẩn hóa từ khác đi; bảng trên cho thấy cấu trúc index sau khi quyết định đó đã được áp dụng.

## AND và OR trở thành giao và hợp danh sách

Query **red AND apple** hỏi tài liệu nào có cả hai term. Lấy hai postings list:

~~~text
red:   [D1, D3]
apple: [D1, D2, D3]
-------------------
AND:   [D1, D3]
~~~

Có thể giao hai danh sách đã sắp bằng cách so sánh ID hiện tại ở mỗi danh sách, tăng con trỏ ở danh sách có ID nhỏ hơn. Khi gặp cùng ID thì ghi vào kết quả và tăng cả hai. Với list có kích thước m và n, cách cơ bản này cần tối đa cỡ m+n bước; nếu một list rất ngắn, có thể chọn chiến lược khác để tránh đọc phần không cần.

Query **red OR fresh** lấy hợp: D1 có red; D2 có fresh; D3 có cả hai. Kết quả ID là D1, D2, D3 — mỗi tài liệu chỉ xuất hiện một lần dù thỏa nhiều nhánh.

~~~text
red:   [D1, D3]
fresh: [D2, D3]
-------------------
OR:    [D1, D2, D3]
~~~

Với bitmap, AND/OR tương ứng với phép AND/OR bitwise. Hướng thực thi cụ thể phụ thuộc index, số kết quả dự đoán, độ nén và query planner. Query term rất phổ biến có thể tạo postings khổng lồ; planner có thể cần bắt đầu từ term hiếm hơn hoặc chọn một đường khác.

Kết quả lúc này là document có term cần tìm sau khi chuẩn hóa. Đó chưa phải là cụm từ, chưa chắc là đúng substring, và cũng chưa nói tài liệu nào quan trọng hơn.

## Phrase query cần vị trí, không chỉ ID

Query **red AND apple** chỉ yêu cầu cả hai từ có ở đâu đó. Query cụm **“red apple”** còn yêu cầu apple xuất hiện ngay sau red.

Trong D1, red@1 đứng cạnh apple@2, nên khớp phrase. D3 có cả hai từ, nhưng fresh chen giữa: red@1, fresh@2, apple@3. D3 thỏa AND nhưng không thỏa phrase.

~~~text
D1: red@1, apple@2            → phrase “red apple”: có
D2: fresh@1, green@2, apple@3 → thiếu red
D3: red@1, fresh@2, apple@3  → có cả từ, nhưng không liền nhau
~~~

Một positional index giữ vị trí lexeme trong document. Với các vị trí cách nhau một, phrase khớp theo đúng thứ tự; một toán tử proximity rộng hơn có thể cho phép khoảng cách cụ thể. Stop words làm việc này tinh tế hơn: nếu analyzer bỏ từ phổ biến giữa hai từ, query phrase phải giữ khoảng trống vị trí tương ứng thay vì giả như hai lexeme vốn liền nhau. Tên hàm và cú pháp khác nhau theo database, nhưng nguyên lý là postings cung cấp candidate IDs, positions quyết định thứ tự/khoảng cách.

Positions tăng kích thước index và chi phí cập nhật. Nếu ứng dụng chỉ cần kiểm tra từ xuất hiện ở đâu đó, lưu vị trí đầy đủ có thể là khoản không cần thiết; nếu cần phrase search hoặc proximity ranking, không có vị trí thì query không thể suy ra thứ tự từ chỉ bằng document IDs.

## Substring và lỗi gõ dùng n-gram theo cách khác

Full-text index thường coi từ là đơn vị. Nhưng LIKE '%apple%' hỏi xem chuỗi ký tự “apple” nằm ở đâu trong trường, có thể bên trong một từ dài. B-tree theo thứ tự ký tự có thể hỗ trợ một số tìm kiếm prefix như LIKE 'app%' khi engine/collation cho phép, vì chuỗi khớp tạo một vùng thứ tự. Với wildcard đứng đầu như %apple%, không có một điểm bắt đầu duy nhất để B-tree nhảy tới; thường phải xem nhiều giá trị, trừ khi có một index phù hợp khác.

Một **n-gram index** chia chuỗi thành các đoạn n ký tự liên tiếp. Với trigram (n=3):

~~~text
hello → hel, ell, llo
~~~

Đây là mô hình n-gram cơ bản, chưa tính ký tự đệm ở ranh giới. pg_trgm của PostgreSQL có biến thể cụ thể: bỏ ký tự không phải chữ hoặc số và thêm khoảng trắng đệm quanh từng từ, nên tập trigram thực tế khác ba mảnh minh họa.

Mỗi trigram có postings list các tài liệu hoặc giá trị chứa nó. Tìm một substring đủ dài thì giao các list để lấy các ứng viên, rồi kiểm tra chuỗi đầy đủ để loại kết quả không đúng thứ tự hoặc không liền nhau. Index giúp tránh quét mọi văn bản trong nhiều trường hợp, nhưng cần lưu rất nhiều trigram. Chuỗi quá ngắn hoặc pattern không sinh được trigram hữu ích thì không thể thu hẹp tốt; một số implementation sẽ phải đọc gần như toàn bộ index. PostgreSQL 18 pg_trgm là ví dụ hỗ trợ pattern không cần neo bên trái, nhưng tài liệu cũng cảnh báo pattern không trích được trigram có thể thành full-index scan.

N-gram cũng giúp gợi ý chính tả. Nếu người dùng gõ “aple”, những từ chia sẻ nhiều trigram có thể thành ứng viên gần đúng. Nhưng trigram similarity không phải khoảng cách edit; chúng là một cách đánh giá gần nhau dựa trên các đoạn ký tự chung.

Một cách khác là dùng **edit distance**: đếm số lần chèn, xóa hoặc thay ký tự để biến từ truy vấn thành từ trong từ điển. Lucene mô tả việc tìm các term trong một khoảng edit distance bằng automaton. Với “aple”, “apple” cách một lần chèn ký tự; engine mở rộng query sang term gần đó rồi lấy postings của term đó. Mỗi term được mở rộng sẽ làm tăng số list phải tra và kết quả có thể nhiễu. Ngưỡng chặt thì ít kết quả sai hơn nhưng có thể bỏ sót; ngưỡng rộng thì tìm được nhiều biến thể nhưng ứng viên tăng.

## Ứng viên khớp không đồng nghĩa với kết quả phù hợp nhất

Index trước hết giúp thu hẹp tập tài liệu có khả năng khớp. **Retrieval** trả lời “tài liệu nào thỏa điều kiện từ/ngữ nghĩa đã đặt?”. **Ranking** trả lời “nên xếp tài liệu khớp nào lên trước?”. Hai bước liên quan nhưng không giống nhau.

Một search engine có thể chấm điểm dựa trên số lần term xuất hiện, khoảng cách giữa các term, từ nằm ở tiêu đề hay thân bài, độ dài document, thời điểm cập nhật hoặc quy tắc nghiệp vụ. Tài liệu ngắn chứa từ chính trong tiêu đề có thể hữu ích hơn tài liệu dài nhắc từ đó một lần. Nhưng “liên quan” không phải chân lý khách quan: trọng số nên theo cách người dùng cần chọn kết quả. Chấm điểm còn có thể phải đọc vector/metadata của từng ứng viên, dù inverted index đã tìm được ID của chúng.

Index gần đúng cũng có thể trả **false positive**: một chữ ký/bitmap vùng chỉ cho biết “có thể khớp”. Database lấy lại dòng gốc và kiểm tra điều kiện thật trước khi trả kết quả. Vì thế, “index tìm ra” đôi khi chỉ có nghĩa là “đưa vào tập cần kiểm tra”.

Đừng dùng full-text ranking để thay cho kiểm tra khóa chính xác. Nếu cần đúng A1024, equality trên khóa là câu hỏi thích hợp. Nếu cần gợi ý mã gần đúng, fuzzy search có thể xếp ứng viên, nhưng ứng dụng vẫn phải cho biết đó là gợi ý chứ không phải xác nhận một bản ghi đúng.

## Index được ghi và merge ra sao?

Khi thêm một document, database phải phân tích nó thành term, positions và postings mới. Nếu document được sửa, các term cũ có thể cần bỏ và term mới cần thêm. Một từ phổ biến có thể khiến nhiều danh sách phải thay đổi cùng lúc.

Một cách triển khai log-structured được DDIA mô tả qua Lucene: term và postings được ghi vào các segment sắp xếp kiểu SSTable; segment mới được thêm mà không sửa mọi file cũ; background merge hợp nhất nhiều segment thành ít segment hơn. Khi tìm kiếm, engine dò term trong từng segment liên quan rồi hợp kết quả. Merge tốn đọc/ghi và CPU, nhưng dọn bớt dữ liệu cũ và giúp tránh phải mở quá nhiều segment cho mỗi query.

~~~text
document mới
    ↓ tokenize / normalize / tạo postings
segment mới bất biến
    ↓ query đọc nhiều segment và hợp kết quả
background merge / loại entry cũ
    ↓
ít segment hơn, vẫn giữ cùng term → postings
~~~

Điều này đổi chi phí cập nhật thành compaction, dung lượng tạm và công việc truy vấn qua nhiều segment. Không phải mọi full-text index dùng đúng cùng implementation; PostgreSQL GIN cũng dùng postings nhưng cấu trúc và maintenance cụ thể khác Lucene. Đừng suy ra “mọi search index là LSM” chỉ từ ví dụ segment.

## Một implementation cụ thể trong PostgreSQL

PostgreSQL 18 cho thấy các khái niệm này qua tsvector và tsquery. to_tsvector phân tích/chuẩn hóa document thành lexemes và giữ positions; plainto_tsquery có thể biến chuỗi người dùng thành điều kiện AND; phraseto_tsquery tạo điều kiện theo thứ tự. Ví dụ dưới đây chỉ minh họa cách gọi của PostgreSQL, không phải cú pháp chung cho mọi database. Vì đây là expression index, query cần dùng cùng biểu thức và cấu hình để planner nhận ra index:

~~~sql
CREATE INDEX products_search_idx
ON products USING GIN (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))
);
~~~

Khi tìm, cùng biểu thức đó xuất hiện trong điều kiện:

~~~sql
SELECT product_id, title
FROM products
WHERE to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))
      @@ plainto_tsquery('english', 'red apple');
~~~

Có thể tạo GIN index trên tsvector để tăng tốc tra term. PostgreSQL mô tả GIN như inverted index: mỗi lexeme có một danh sách nén các vị trí dòng chứa nó. Danh sách này giúp tìm ứng viên, nhưng không phải bản sao đầy đủ của document; các điều kiện cần thông tin mà index không giữ, chẳng hạn weight label, cần được kiểm tra lại trên dòng. Vị trí của từ nằm trong tsvector, nên câu tìm phrase vẫn phải xét đúng thứ tự từ. GiST text index dùng chữ ký lossy hơn và cũng có thể trả ứng viên dương tính giả cần recheck. pg_trgm bổ sung index cho trigram similarity và một số pattern LIKE/regex. Đó là các lựa chọn implementation, không phải yêu cầu mọi database phải có GIN hoặc GiST.

## Lần theo một query trước khi chọn index

Giả sử người mua tìm **“red apple”** trong ba mô tả trên:

1. Analyzer chuẩn hóa query thành term; nếu “apples” được stem thành “apple”, document và query phải dùng cùng cấu hình.
2. Inverted index lấy postings của red là [D1, D3] và apple là [D1, D2, D3].
3. AND tạo candidates [D1, D3].
4. Phrase positions loại D3 vì fresh nằm giữa hai term; kết quả phrase còn D1.
5. Ranking xếp các document phrase/match theo quy tắc riêng. Nếu query là substring hoặc typo, trigram/edit-distance tạo thêm một đường candidate khác.
6. Nếu document bị sửa, index phải cập nhật postings hoặc ghi trạng thái mới rồi dọn segment cũ qua maintenance.

Hãy tự dựng lại postings rồi trả lời:

- red OR fresh trả về những ID nào? D1, D2, D3.
- Vì sao D3 có thể khớp red AND apple nhưng không khớp phrase “red apple”? Vì index giữ hai term, còn positions cho thấy có từ fresh nằm giữa.
- Query mã khóa chính xác A1024 có cần full-text search không? Không; equality trên khóa phù hợp hơn.
- Vì sao B-tree có thể hỗ trợ prefix app% mà không tự giải quyết %app%? Prefix có thể tạo khoảng liên tục trong thứ tự; wildcard đầu chuỗi không cho điểm bắt đầu tương tự.
- Khi nào R-tree hợp hơn B-tree ghép (latitude, longitude)? Khi cần thu hẹp đồng thời một vùng trên nhiều trục, thay vì lọc theo một khoảng lexicographic rồi kiểm tra trục khác.

---

## Nguồn đọc

- *Designing Data-Intensive Applications*, ấn bản 2, Chương 4, PDF pp.169–171: concatenated và multidimensional indexes, R-tree, term/postings, bitmap intersection, Lucene segments, trigram và edit distance. Phần vector embeddings bắt đầu ở p.171 và được để cho bài riêng.
- Cùng sách, Chương 13, “Composing Data Storage Technologies,” PDF p.571: full-text index như một kiểu cấu trúc truy vấn được tích hợp trong database.
- [PostgreSQL 18: Full Text Search Introduction](https://www.postgresql.org/docs/18/textsearch-intro.html): document, token/lexeme, normalization và match operators.
- [PostgreSQL 18: Controlling Text Search](https://www.postgresql.org/docs/18/textsearch-controls.html): positions, phrase queries, weights và ranking.
- [PostgreSQL 18: Preferred Index Types for Text Search](https://www.postgresql.org/docs/18/textsearch-indexes.html): GIN postings và GiST lossy signatures.
- [PostgreSQL 18: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html): trigram similarity, pattern search và giới hạn khi không trích được trigram.


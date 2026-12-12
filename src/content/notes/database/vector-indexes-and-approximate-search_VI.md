---
title: "Database tìm những vector gần nhau bằng cách nào?"
category: "Database"
tags: ["database", "vector-search", "index", "approximate-nearest-neighbors"]
description: "Từ embeddings và khoảng cách đến exact search, IVF, HNSW, quantization, bộ lọc và cách đo recall."
updated: 2026-11-05
translationKey: "database/vector-indexes-and-approximate-search"
---

Một người có thể hỏi “làm sao đóng tài khoản?” dù trang trợ giúp được đặt tên “hủy đăng ký”. Tìm theo đúng từ có thể bỏ lỡ hai nội dung gần nghĩa đó. Semantic search thử biểu diễn câu hỏi và tài liệu thành các vector, rồi tìm những vector gần nhau.

Database có thể lưu các vector ấy cạnh bản ghi gốc và lập index để tìm nhanh. Nhưng “gần” ở đây có nghĩa toán học do một model và một metric xác định; nó không chứng minh hai câu thực sự nói cùng điều. Bài này đi từ vector đầu vào đến phép đo khoảng cách, exact search, IVF, HNSW và quantization, rồi tính một ví dụ cho thấy index gần đúng có thể bỏ lỡ hàng xóm gần nhất.

## Embedding là tọa độ, không phải định nghĩa của tài liệu

Embedding model nhận văn bản, hình ảnh hoặc dữ liệu khác rồi biến nó thành một dãy số. Chẳng hạn, một mô hình minh họa có thể ánh xạ “hủy đăng ký” thành [0.82, 0.18, 0.73] và “đóng tài khoản” thành [0.79, 0.22, 0.70]. Hai dãy có thể gần nhau vì model được huấn luyện để đặt nội dung tương tự vào những vùng gần nhau trong không gian.

Các con số không phải ba thuộc tính có thể giải nghĩa riêng như “giá”, “màu” và “kích cỡ”. Chúng là tọa độ trong một không gian do model học. Model thực tế thường có hàng trăm hoặc hàng nghìn chiều. Model embedding thường dựa trên neural network. Sách nêu Word2Vec, BERT và GPT như các ví dụ xử lý văn bản; những hướng tiếp theo mở rộng sang hình ảnh, âm thanh, video, rồi đến model đa phương thức có thể đưa nhiều loại nội dung vào một không gian chung. Phần huấn luyện model nằm ngoài phạm vi bài; database nhận vector để lưu và tìm.

Sách minh họa bằng một không gian ba chiều: embedding của một trang Wikipedia về nông nghiệp có thể là `[0.38, 0.83, 0.41]`, còn trang về rau củ có thể nằm gần đó ở `[0.36, 0.64, 0.67]`. Một trang về schema có thể ở xa hơn, chẳng hạn `[0.85, 0.10, -0.52]`. Đây là tọa độ do model tạo ra, không phải ba thuộc tính có tên mà ta có thể đọc riêng.

Đừng nhầm embedding vector với vectorized execution. Ở query engine, vectorized processing xử lý một batch giá trị bằng code tối ưu; embedding vector là mảng số thực biểu diễn một điểm trong không gian nhiều chiều. Cùng chữ vector nhưng nói về hai cơ chế khác nhau.

Database không tự hiểu văn bản rồi tạo vector; ứng dụng hoặc model embedding phải tạo vector của tài liệu và vector của câu hỏi. Query có thể ghép thêm ngữ cảnh như vị trí người dùng nếu sản phẩm cần. Vector tài liệu và query cần cùng số chiều và cùng hệ tọa độ, thường là cùng model/version.

~~~mermaid
flowchart LR
  D["Văn bản tài liệu"] --> M["Embedding model v1"]
  Q["Câu hỏi người dùng"] --> M
  M --> V["Vector tài liệu và vector query"]
  V --> I["Exact scan hoặc vector index"]
  I --> C["Candidate ID và khoảng cách"]
  C --> R["Đọc lại bản ghi, áp dụng filter hoặc xếp hạng"]
~~~

Vì thế, vector là dữ liệu dẫn xuất từ nội dung gốc. Nên lưu định danh model/version và cập nhật vector cùng lúc hoặc theo quy trình có thể kiểm tra khi văn bản đổi. Không nên so trực tiếp vector được tạo từ hai model khác nhau chỉ vì chúng có cùng số chiều: mỗi model có thể học một hệ tọa độ khác.

## Metric quyết định “gần” nghĩa là gì

Một index vector cần một quy tắc so sánh. Với Euclidean distance, ta đo đường thẳng giữa hai điểm; giá trị nhỏ hơn nghĩa là gần hơn. Với cosine similarity, ta so góc giữa hai vector; giá trị lớn hơn thường được xem là gần hơn. Một số database sắp kết quả theo cosine distance, tức một trừ cosine similarity, nên khi đó giá trị nhỏ hơn lại tốt hơn. Inner product là một lựa chọn khác và còn phụ thuộc độ dài vector.

Xét query q = (1, 0) và ba điểm:

| Điểm | Tọa độ | Euclidean distance tới q | Cosine similarity với q |
| --- | --- | ---: | ---: |
| A | (2, 0) | 1.00 | 1.00 |
| B | (0.8, 0.8) | 0.82 | 0.71 |
| C | (0.1, 0) | 0.90 | 1.00 |

Theo Euclidean, B gần nhất, rồi C, rồi A. Theo cosine, A và C cùng hướng với q nên có điểm 1.00, cao hơn B. Hai phép đo đang trả lời hai câu hỏi khác nhau: Euclidean để ý cả vị trí lẫn độ dài; cosine chủ yếu để ý hướng. Nếu mọi vector đã được chuẩn hóa về độ dài 1, thứ tự theo cosine và inner product có thể tương đương; nếu chưa, không được mặc nhiên coi chúng thay thế nhau.

Chọn metric theo cách model được huấn luyện và mục tiêu sản phẩm. Khoảng cách nhỏ không đảm bảo nội dung đúng, mới, an toàn hoặc hữu ích. Embedding có thể đặt hai câu vào gần nhau nhưng không biết người dùng đang cần một câu trả lời chính xác hay chỉ một chủ đề liên quan.

## Exact search là thước chuẩn

Cách trực tiếp nhất là tính khoảng cách từ query tới từng vector trong tập dữ liệu, rồi lấy k vector tốt nhất. Nếu có N vector, mỗi vector d chiều, công việc tăng xấp xỉ theo N × d. Cách này dễ hiểu và cho top-k chính xác theo metric đã chọn, nhưng trở nên tốn kém khi số vector lớn hoặc query liên tục.

Exact search vẫn rất quan trọng. Nó phù hợp với tập nhỏ, điều kiện cần không bỏ sót, hoặc trường hợp filter làm tập cần xét còn ít. Nó cũng là đáp án chuẩn để đo index gần đúng. Tài liệu pgvector 0.8.7 mô tả exact nearest-neighbor search là mặc định; khi thêm index ANN, kết quả có thể khác vì index đánh đổi một phần recall lấy tốc độ.

Ví dụ dưới đây là cú pháp của PostgreSQL với extension pgvector. Vector ba chiều chỉ để minh họa; vector của model thật thường dài hơn và phải khớp số chiều đã khai báo:

~~~sql
CREATE EXTENSION vector;

CREATE TABLE help_pages (
  id bigint PRIMARY KEY,
  model_version text NOT NULL,
  body text NOT NULL,
  embedding vector(3) NOT NULL
);

CREATE INDEX help_pages_embedding_idx
ON help_pages USING hnsw (embedding vector_l2_ops);

SELECT id, embedding <-> '[0.2,0.7,0.1]' AS distance
FROM help_pages
WHERE model_version = 'embed-v1'
ORDER BY embedding <-> '[0.2,0.7,0.1]'
LIMIT 5;
~~~

Nếu không có ANN index được chọn, database có thể so với mọi vector phù hợp rồi trả top 5. Có index ANN, nó thường chỉ đọc một tập ứng viên; query vẫn dùng cùng metric nhưng không nhất thiết đã nhìn thấy mọi hàng xóm tốt nhất.

## Index gần đúng tạo một tập ứng viên

Index ANN không đơn giản là “một cách tính khoảng cách nhanh hơn”. Nó giảm lượng vector cần kiểm tra bằng cách tổ chức không gian hoặc đường đi giữa các điểm. Truy vấn tìm một số khu vực, danh sách hoặc node có khả năng chứa đáp án, sau đó xếp hạng ứng viên tìm được.

Nếu đáp án thật nằm ở khu vực không được mở hoặc node chưa được thăm, index có thể bỏ lỡ nó. Tăng số vùng hoặc node được khảo sát thường tìm được nhiều hàng xóm thật hơn nhưng làm query tốn thêm công. Vì vậy cần tách hai khái niệm:

- **Exact top-k:** k kết quả thật gần nhất theo metric trên toàn bộ tập đủ điều kiện.
- **ANN top-k:** k kết quả tốt nhất trong những ứng viên index đã xét; chúng có thể khác exact top-k.

DDIA lưu ý R-tree dùng tốt cho một số dữ liệu nhiều chiều ở mức thấp nhưng không hoạt động tốt với vector có rất nhiều chiều; vì vậy hệ thống dùng index vector chuyên biệt. IVF và HNSW tạo candidate theo hai cách khác nhau.

## IVF chia vector thành các vùng

Inverted file index (IVF) nhóm vector quanh các centroid. Khi dựng index, hệ thống học một số tâm cụm rồi gán mỗi vector vào danh sách của tâm gần nhất. Khi query, nó tìm các centroid gần query và chỉ dò một số danh sách tương ứng.

~~~text
Các vector ──gán theo centroid──> list 1 | list 2 | list 3 | ...
Query       ──chọn centroid gần──> dò nprobe danh sách
                               └──> tính khoảng cách trên vector trong các list đó
~~~

Nếu query chỉ dò một list nhưng hàng xóm thật nằm trong list kế bên, nó có thể không bao giờ được so sánh. Tăng số list được dò thường nâng recall và tăng công việc; nếu duyệt hết mọi list rồi so vector thật, kết quả có thể thành exact nhưng lợi ích bỏ qua dữ liệu cũng mất đi.

IVF cần dữ liệu đại diện để học các vùng. Nếu xây index trước khi có đủ dữ liệu, hoặc dữ liệu mới phân bố khác hẳn dữ liệu huấn luyện, việc phân vùng có thể kém phù hợp. Cùng một ý tưởng có tên tham số khác nhau: Faiss dùng `nprobe`, còn pgvector 0.8.7 dùng `ivfflat.probes` để chỉ số list được xem. Tăng số probe thường tăng recall nhưng cũng tăng công việc và thời gian truy vấn. Tên tham số cụ thể phụ thuộc implementation.

## HNSW lần theo đồ thị từ thưa đến dày

Hierarchical Navigable Small World (HNSW) nối các vector gần nhau thành đồ thị nhiều tầng. Tầng trên có ít node và giúp đi nhanh qua không gian; tầng dưới dày hơn để tìm quanh vùng gần query. Truy vấn bắt đầu từ một node ở tầng trên, đi tới node gần query hơn, rồi dùng node đó làm điểm bắt đầu ở tầng thấp kế tiếp. Quá trình tiếp tục đi xuống đến tầng cuối cùng; Figure 4-11 minh họa các tầng thưa dần và đường lần theo cạnh này.

Mỗi cạnh là một lối đi tới ứng viên khác, chứ không phải lời khẳng định node kia chắc chắn là đáp án. Search phải giới hạn số node/candidate được mở rộng để giữ latency hợp lý. Nếu đường đi không dẫn tới vùng của hàng xóm thật trước khi hết ngân sách, kết quả sẽ bỏ sót. Tăng ngân sách tìm kiếm có thể tăng recall và latency. HNSW cũng cần lưu cạnh đồ thị; pgvector 0.8.7 ghi nhận HNSW thường tốn bộ nhớ và thời gian xây dựng nhiều hơn IVFFlat, trong khi có thể dựng mà không cần bước train centroid.

Một hình đồ chơi dưới đây không phải thuật toán đầy đủ của HNSW. Giả sử ngân sách chỉ cho thăm E, C và A; index dừng trước khi mở rộng sang B và D:

~~~mermaid
flowchart LR
  Q["Query q = (0, 0)"] -. "bắt đầu" .-> E["E = (4, 0)"]
  E ==> C["C = (3, 0)"]
  C ==> A["A = (1, 0)"]
  A --- B["B = (0, 2)"]
  B --- D["D = (-1, 1), hàng xóm thật"]
~~~

HNSW có các nút, tham số và chi tiết bảo trì riêng; hình chỉ giải thích ý tưởng “đi theo cạnh với ngân sách hữu hạn”. Xóa, cập nhật, chèn mới và xây lại index có hành vi phụ thuộc implementation. Đừng suy ra mọi database quản lý đồ thị như nhau chỉ từ hình khái niệm này.

## Quantization giảm dung lượng bằng cách xấp xỉ số

Nếu vector có d chiều lưu bằng số thực 32-bit, riêng giá trị tọa độ tốn khoảng 4d byte, chưa tính ID, cạnh, codebook hay overhead của index. Với d=768, đó là 3,072 byte mỗi vector. Quantization mã hóa vector bằng ít bit hơn để giảm dung lượng và có thể tăng số vector nằm trong bộ nhớ, đổi lại khoảng cách tính từ mã nén không còn chính xác hoàn toàn.

Có vài cơ chế khác nhau:

| Cách mã hóa | Ý tưởng | Cái phải đánh đổi |
| --- | --- | --- |
| Scalar/half precision | Mỗi tọa độ được lưu bằng số ít bit hơn, chẳng hạn 16-bit thay vì 32-bit | Giảm bytes, nhưng làm tròn giá trị có thể đổi thứ tự các hàng xóm sát nhau |
| Binary quantization | Mỗi chiều được thay bằng bit theo một quy tắc; so sánh có thể dùng Hamming distance | Rất gọn, nhưng mất nhiều thông tin về độ lớn của từng tọa độ |
| Product quantization | Chia vector thành các đoạn nhỏ; mỗi đoạn được thay bằng mã của một tâm trong codebook | Mã mỗi vector ngắn, nhưng cần học/lưu codebook và khoảng cách là xấp xỉ |

Ví dụ, nếu vector 768 chiều chia thành 96 đoạn, mỗi đoạn chứa 8 chiều và dùng một mã 8-bit, mã mỗi vector chiếm khoảng 96 byte thay vì 3,072 byte cho các tọa độ 32-bit ban đầu. Con số này chưa tính codebook, ID hay cấu trúc index. Mã ngắn hơn giúp tiết kiệm bộ nhớ; nó không tự bảo toàn chính xác thứ tự mọi hàng xóm.

Một cách giảm sai số là lấy nhiều ứng viên bằng mã nén, rồi tính lại khoảng cách trên vector gốc để xếp hạng. Bước re-ranking sửa thứ tự trong tập đã lấy ra, nhưng không thể khôi phục một hàng xóm chưa từng được đưa vào candidate set. pgvector 0.8.7 có ví dụ binary quantization và re-ranking; Faiss mô tả scalar và product quantization. Đây là lựa chọn implementation, không phải một chuẩn định dạng chung.

## Bộ lọc làm thay đổi số kết quả

Câu hỏi thực tế thường có cả điều kiện metadata: “tìm 5 trang gần query nhất trong danh mục billing” hoặc “trong tenant này”. Nếu ANN index lấy ứng viên toàn cục trước rồi mới áp dụng WHERE, nhiều ứng viên gần nhất có thể thuộc danh mục khác và bị loại. Kết quả cuối cùng khi đó có thể ít hơn LIMIT yêu cầu, dù bảng vẫn còn nhiều dòng phù hợp.

Tài liệu pgvector nêu ví dụ HNSW xét 40 ứng viên, còn filter chỉ giữ 10%: trung bình còn khoảng 4 dòng sau filter. Đó là ví dụ của tham số mặc định trong pgvector, không phải quy luật cho mọi index. Các hệ thống có thể hỗ trợ tăng search budget, iterative scans, index riêng cho giá trị chọn lọc hoặc partition dữ liệu. Khi filter rất chặt, dùng B-tree để chọn ít dòng rồi exact search trên phần đó đôi khi hợp lý hơn ANN.

Cần kiểm tra query thật với độ chọn lọc của filter thật. Nếu nhiều tenant dùng chung một ANN index, ứng viên của tenant khác cũng có thể ảnh hưởng lượng công và recall; ranh giới tenant/partition phải được thiết kế theo yêu cầu cô lập và cách index xử lý filter.

## Một ví dụ nhỏ cho thấy ANN có thể bỏ sót

Quay lại query q=(0,0). Khoảng cách Euclidean thật là:

| ID | Tọa độ | Khoảng cách tới q |
| --- | --- | ---: |
| A | (1, 0) | 1.00 |
| D | (-1, 1) | 1.41 |
| B | (0, 2) | 2.00 |
| C | (3, 0) | 3.00 |
| E | (4, 0) | 4.00 |

Exact top-2 là A và D. Trong đồ thị minh họa, search bắt đầu ở E rồi tới C và A. Nếu ngân sách dừng ở đó, các ứng viên gần nhất mà nó thấy là A và C; D còn gần query hơn C nhưng chưa được thăm. ANN trả {A,C}, exact trả {A,D}.

Recall@k đo phần kết quả exact xuất hiện trong danh sách ANN:

~~~text
recall@2 = |{A, C} ∩ {A, D}| / 2
          = 1 / 2
          = 0.5
~~~

Điểm số này nói rằng ANN tìm được một trong hai hàng xóm đúng. Nó không nói hai kết quả có ích như nhau với người dùng; relevance vẫn cần đánh giá theo sản phẩm. Nhưng recall là cách định lượng để so index với exact baseline khi thử các mức search budget khác nhau.

## Đo chất lượng và chi phí cùng lúc

Đừng chọn index chỉ vì tên phổ biến hoặc một benchmark không giống dữ liệu của mình. Với cùng query và filter đại diện, so exact search với từng cấu hình ANN:

1. So tập top-k để tính recall@k; đo cả ranking nếu thứ tự trong top-k quan trọng.
2. Đo latency p50/p95/p99 và throughput ở mức concurrency thật.
3. Ghi bộ nhớ index, dung lượng vector, thời gian tạo index và ảnh hưởng của insert/update/delete.
4. Lặp lại với các nhóm query, độ chọn lọc filter và phân bố dữ liệu khác nhau.
5. Tăng IVF probes hoặc HNSW search budget để vẽ trade-off recall–latency, không chỉ chụp một con số.

Flat exact phù hợp khi tập nhỏ hoặc bỏ sót không chấp nhận được. IVF thường hợp khi chia cụm giúp bỏ qua nhiều vector và có thể tune số list cần dò. HNSW thường đáng xem khi cần latency/recall tốt và chấp nhận thêm chi phí bộ nhớ, dựng index. Quantization phù hợp khi footprint vector là giới hạn, nếu có cách đo sai số và re-rank candidate. Đây là điểm bắt đầu để benchmark, không phải luật chọn index cố định.

## Giữ vector gắn với bản ghi và model

Vector thường là biểu diễn dẫn xuất; văn bản gốc mới là thứ cần hiển thị hoặc kiểm chứng. Khi văn bản thay đổi, embedding cũ có thể không còn phản ánh nó. Khi model đổi, cùng một văn bản có thể chuyển sang tọa độ khác. Có thể lưu model/version và số chiều cùng vector, rồi tạo một bộ vector/index mới hoặc giữ chúng thành hai nhóm tách biệt trong thời gian chuyển đổi.

Đừng ghép query vector của model mới với document vector của model cũ chỉ vì kiểu dữ liệu cho phép. Database có thể kiểm tra số chiều, nhưng không tự biết hai vector có cùng hệ tọa độ ngữ nghĩa hay không. Với một lần đổi model lớn, thường phải tạo lại vector của tập tài liệu và cập nhật index theo kế hoạch, rồi mới chuyển query sang model mới.

## Tự kiểm tra

- Nếu bảng chỉ có vài trăm vector và không được bỏ lỡ hàng xóm nào, bắt đầu từ đâu? Exact search; nó đơn giản và tạo baseline để đo sau này.
- ANN trả {A,C}, còn exact trả {A,D}. Recall@2 là bao nhiêu? Một nửa: chỉ A xuất hiện trong cả hai top-2.
- Vì sao query WHERE category='billing' có thể trả ít hơn LIMIT 5 dù còn nhiều trang billing? ANN có thể lấy candidate rồi mới áp filter; các candidate ngoài category bị loại.
- Quantization có thể tiết kiệm bộ nhớ mà vẫn xếp hạng gần đúng bằng cách nào? Tìm candidate bằng mã nén, rồi tính lại khoảng cách trên vector gốc; cách này không cứu được candidate đã bị bỏ sót.
- Vector có khoảng cách nhỏ nhất có chắc là nội dung đúng nhất không? Không. Nó chỉ gần theo metric trong không gian do model tạo; cần kiểm tra nội dung và đánh giá relevance.
- Vì sao cần cùng model/version cho query và tài liệu? Mỗi model tạo hệ tọa độ riêng; tọa độ cùng số chiều chưa chắc có thể so sánh có ý nghĩa.

---

## Nguồn đọc

- *Designing Data-Intensive Applications*, ấn bản 2, Chương 4, PDF pp.171–173: semantic embeddings, cosine/Euclidean, phân biệt vectorization, exact vector search, IVF, HNSW và Figure 4-11. Các chi tiết triển khai sâu hơn được ghi là ngoài phạm vi của sách.
- [pgvector v0.8.7 README](https://github.com/pgvector/pgvector/blob/v0.8.7/README.md): exact/ANN behavior, HNSW/IVFFlat parameters, filter behavior, quantization, recall checks.
- [Faiss indexes](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes): flat, IVF, scalar quantization và product quantization.
- [Faiss index selection guidelines](https://github.com/facebookresearch/faiss/wiki/Guidelines-to-choose-an-index): chọn theo exactness, memory, recall và search budget.

---

---
title: "Khi quan hệ giữa dữ liệu trở thành phần chính"
category: "Database"
tags: ["database", "graph", "property-graph", "rdf", "sparql", "datalog", "recursive-sql"]
description: "Theo một truy vấn nhiều bước qua người và địa điểm để hiểu property graph, RDF, traversal có độ dài thay đổi, Cypher, SPARQL, Datalog và SQL đệ quy."
updated: 2026-11-05
translationKey: "database/graph-data-models-and-query-languages"
---

Một bảng nối có thể mô tả An làm việc tại công ty C1. Nhưng nếu ứng dụng cần lần từ An đến nơi cô sinh ra, đi theo nhiều cấp địa lý để tìm quốc gia, rồi từ nơi cô sống đi tiếp tới châu lục, số bước nối không còn cố định. Ta vẫn có thể biểu diễn dữ liệu bằng bảng, nhưng câu truy vấn phải tự mô tả một đường đi có độ dài thay đổi.

Đó là lúc **mối quan hệ** trở thành phần chính của bài toán. Bài này dùng một mạng người–địa điểm nhỏ để giải thích graph, cách lưu liên kết, và vì sao có nhiều ngôn ngữ truy vấn khác nhau. Ta sẽ theo cùng một câu hỏi qua Cypher, SPARQL, Datalog và SQL đệ quy: tìm người sinh ở Việt Nam và hiện sống tại châu Âu.

## Node, edge và identity

Một graph gồm **node** (còn gọi là vertex) và **edge** (còn gọi là relationship). Node đại diện cho một thực thể như người, thành phố hay quốc gia. Edge biểu diễn một quan hệ có hướng từ node này sang node kia, chẳng hạn `BORN_IN`, `LIVES_IN` hoặc `WITHIN`.

Ta tạo dữ liệu địa điểm như sau:

~~~mermaid
graph LR
  An["Person: An"] -->|BORN_IN| DN["Location: Đà Nẵng"]
  DN -->|WITHIN| VN["Location: Việt Nam"]
  VN -->|WITHIN| AS["Location: Châu Á"]
  An -->|LIVES_IN| Lyon["Location: Lyon"]
  Lyon -->|WITHIN| France["Location: Pháp"]
  France -->|WITHIN| Europe["Location: Châu Âu"]
  Binh["Person: Bình"] -->|BORN_IN| Lyon
  Binh -->|LIVES_IN| DN
~~~

Hình trong DDIA cố ý trộn nhiều độ chi tiết: Lucy sinh ở Idaho, được biểu diễn ở cấp bang; Alain sinh ở Saint-Lô, được biểu diễn ở cấp thành phố; cả hai hiện sống tại London. Mạng địa lý đi từ Mỹ qua bang Idaho, còn phía Pháp có vùng, département và thành phố; London nằm trong England, England trong UK. Các edge `WITHIN` nối đúng những cấp có trong từng địa điểm—ta không cần ép mọi nơi vào một cây địa lý có số tầng cố định.

Mỗi node cần một **identity** ổn định để các quan hệ cùng trỏ tới đúng thực thể. Tên hiển thị không đủ làm identity: có thể có nhiều thành phố tên “Paris”, một người đổi tên, hoặc hai người trùng tên. Ta có thể gán `person:17` cho An và `location:42` cho Đà Nẵng; nhãn `Person`/`Location` cho biết loại, còn thuộc tính `name` để hiển thị.

Trong **property graph** (labeled property graph), một node thường có identity, một hay nhiều nhãn và tập thuộc tính dạng khóa–giá trị. Một edge cũng có identity, node đầu (*tail*), node cuối (*head*), nhãn quan hệ và thuộc tính riêng. Ví dụ edge “An làm việc tại công ty C1 từ tháng 3” có thể mang `started_on`, `ended_on` và `role`. Thuộc tính này mô tả chính lần kết nối, không nhất thiết thuộc riêng An hay công ty.

Nhãn cho phép một graph chứa nhiều kiểu node và quan hệ trong cùng cấu trúc. Mô hình này thường linh hoạt hơn schema bảng cố định khi loại quan hệ mới xuất hiện; điều đó không có nghĩa mọi liên kết đều hợp lệ về nghiệp vụ. Ứng dụng vẫn cần quy định ai được nối với ai, thuộc tính nào bắt buộc và edge nào được phép trùng.

Hướng đi có ý nghĩa. `An -[:BORN_IN]-> Đà Nẵng` nói An sinh ở Đà Nẵng; nó không tự đồng nghĩa với edge ngược. Hệ thống có thể hỗ trợ đi theo edge vào hoặc ra, nhưng dữ liệu và truy vấn cần xác định rõ chiều. Nếu mỗi quan hệ cần tìm theo cả hai hướng, cách lưu vật lý thường phải giúp truy cập cả hai phía.

Không phải mọi node trong graph đều phải cùng một kiểu. Một social graph có thể chứa người, địa điểm, sự kiện, lần check-in và bình luận; edge biểu diễn tình bạn, vị trí tổ chức sự kiện hoặc bình luận thuộc bài viết nào. Search engine có thể dựng knowledge graph từ các thực thể và quan hệ được trích ra từ trang web. Đây là ví dụ về graph dị thể: cùng một graph giữ nhiều loại đối tượng và nhiều loại liên kết.

## Vì sao không phải quan hệ nào cũng cần graph?

Mô hình quan hệ xử lý tốt quan hệ nhiều-nhiều quen thuộc bằng bảng nối. `employees(employee_id, company_id, role)` có thể biểu diễn người làm ở công ty; thêm `started_on` và `ended_on` để ghi thời gian. Với các truy vấn có số JOIN đã biết, đây là cách rõ ràng và dễ đặt constraint.

Graph có lợi khi câu hỏi thường đi qua nhiều loại quan hệ, hoặc số bước chưa biết trước. Ví dụ địa điểm có thể được tổ chức theo các cấp khác nhau: một quốc gia có bang rồi hạt, nơi khác có vùng rồi tỉnh. Người dùng có thể sống ở thành phố, nhưng nơi sinh chỉ được biết đến ở cấp tỉnh. Ta vẫn biểu diễn được các mức đó bằng bảng, song một câu hỏi như “người này sinh ở đâu trong quốc gia X?” có thể cần số JOIN khác nhau theo từng nhánh.

Khi quan hệ được lưu thành cạnh, ta cũng có thể áp dụng thuật toán trên graph: chẳng hạn tìm đường ngắn nhất giữa hai điểm hoặc xếp hạng trang web dựa trên mạng liên kết. Ở đây ta tập trung vào cách mô hình hóa và truy vấn dữ liệu; cài đặt các thuật toán đó là một chủ đề riêng.

Quan trọng là sự khác nhau giữa **số quan hệ có trong dữ liệu** và **số bước của truy vấn**. Nhiều-nhiều đơn giản không tự buộc ta dùng graph. Graph đáng cân nhắc khi cần diễn đạt và thực thi việc lần theo các liên kết lặp lại, biến đổi hoặc có độ sâu không biết trước.

## Một graph vẫn có thể được lưu bằng bảng

Mô hình graph ở tầng logic không buộc database phải dùng một cách lưu vật lý riêng. Một biểu diễn quan hệ tổng quát có thể dùng hai bảng:

| `vertices` | Ý nghĩa |
| --- | --- |
| `vertex_id` | Identity ổn định của node. |
| `label` | Loại node, như `Person` hoặc `Location`. |
| `name` | Thuộc tính tên được tách thành cột trong ví dụ query bên dưới. |
| `properties` | Các thuộc tính khác; một engine có thể lưu chúng thành cột hoặc JSON. |

| `edges` | Ý nghĩa |
| --- | --- |
| `edge_id` | Identity của một quan hệ cụ thể. |
| `tail_vertex` | Node nơi edge bắt đầu. |
| `head_vertex` | Node nơi edge kết thúc. |
| `label` | Loại quan hệ, như `BORN_IN` hoặc `WITHIN`. |
| `properties` | Thuộc tính của quan hệ, nếu có. |

Ví dụ giản lược bằng PostgreSQL có thể lưu thuộc tính mở trong `jsonb`, còn các khóa đầu/cuối vẫn là cột quan hệ:

~~~sql
CREATE TABLE vertices (
  vertex_id integer PRIMARY KEY,
  label text,
  name text,
  properties jsonb
);

CREATE TABLE edges (
  edge_id integer PRIMARY KEY,
  tail_vertex integer REFERENCES vertices(vertex_id),
  head_vertex integer REFERENCES vertices(vertex_id),
  label text,
  properties jsonb
);

CREATE INDEX edges_tails ON edges(tail_vertex);
CREATE INDEX edges_heads ON edges(head_vertex);
~~~

Edge table giống bảng nối, nhưng có thể chứa nhiều loại quan hệ khác nhau. Để tìm các edge đi ra từ một node, ta lọc `tail_vertex`; để tìm các edge đi vào, ta lọc `head_vertex`. Vì vậy, hệ thống có thể tạo index trên cả hai cột. Index giúp lần theo cạnh đã chọn, nhưng không đảm bảo mọi traversal đều rẻ: **fan-out**—số cạnh phải xét tại mỗi node—có thể rất lớn, chẳng hạn một node có hàng triệu cạnh.

Graph cũng có thể được biểu diễn bằng **adjacency list**: mỗi node lưu hoặc liên kết tới các node kề. Cách này thuận tiện khi thường đi theo cạnh. **Adjacency matrix** dùng ma trận với hàng/cột đại diện cho node; nó có thể phù hợp với graph dày đặc hoặc một số phép toán dạng ma trận, nhưng dùng không gian tỷ lệ theo bình phương số node nếu lưu đầy đủ. Các ví dụ này mô tả cấu trúc graph, không khẳng định một sản phẩm database cụ thể lưu đĩa đúng bằng mảng hay ma trận như vậy.

Một edge chỉ nối hai node. Một quan hệ có ba bên—ví dụ một bác sĩ, bệnh nhân và bệnh viện cùng tham gia một lần điều trị—khó biểu diễn thành một edge đơn. Ta có thể tạo node `Encounter` cho lần điều trị rồi nối nó với cả ba đối tượng, giữ chi tiết như thời điểm và vai trò trên node sự kiện. Mô hình quan hệ có thể biểu diễn trực tiếp bằng một dòng chứa ba khóa ngoại; graph thường cần node sự kiện hoặc một dạng hypergraph.

## Truy vấn nhiều bước: nơi graph khác JOIN cố định

Trong dữ liệu mẫu:

- An sinh ở Đà Nẵng; Đà Nẵng thuộc Việt Nam, Việt Nam thuộc châu Á.
- An hiện sống ở Lyon; Lyon thuộc Pháp, Pháp thuộc châu Âu.
- Bình sinh ở Lyon và hiện sống ở Đà Nẵng.

Câu hỏi “ai sinh ở Việt Nam và sống tại châu Âu?” cần theo hai đường từ cùng một người:

1. `Person -BORN_IN-> Location -WITHIN*-> Vietnam`
2. `Person -LIVES_IN-> Location -WITHIN*-> Europe`

Dấu `*` diễn đạt rằng có thể đi qua không, một hoặc nhiều edge `WITHIN`. Nếu người sống ngay tại node châu Âu, có thể không cần bước `WITHIN`; nếu ở thành phố, phải đi qua thành phố → quốc gia → châu lục. Độ dài đường phụ thuộc vào chi tiết dữ liệu. Với mẫu trên, An thỏa cả hai điều kiện; Bình không thỏa điều kiện sinh ở Việt Nam lẫn sống tại châu Âu.

Một query khai báo chưa chỉ định thứ tự vật lý phải duyệt. Engine có thể bắt đầu từ mọi người rồi kiểm tra hai đường; hoặc tìm trước node “Việt Nam” và “châu Âu”, đi ngược theo edge để tìm các thành phố và người liên quan. Nếu có index phù hợp và tập ứng viên ban đầu nhỏ, hướng thứ hai có thể tiết kiệm việc. Query planner chọn chiến lược dựa trên thống kê và khả năng của engine; cú pháp graph gọn không tự bảo đảm query chạy nhanh.

## Cypher: mô tả pattern giữa các node

Cypher là ngôn ngữ truy vấn cho property graph. Ta viết hình dạng quan hệ cần khớp bằng node, edge có nhãn và thuộc tính. Ví dụ dưới đây minh họa ý tưởng của query; cú pháp chi tiết có thể khác nhau theo phiên bản và sản phẩm:

Để tạo một phần của graph mẫu, `CREATE` có thể khai báo node rồi nối chúng bằng edge:

~~~cypher
CREATE
  (:Person {id: 17, name: 'An'})
  -[:BORN_IN]->(:Location {id: 42, name: 'Đà Nẵng'})
  -[:WITHIN]->(:Location {id: 43, name: 'Việt Nam'})
~~~

`CREATE` ghi cấu trúc; `MATCH` ở ví dụ sau mô tả pattern cần tìm trên cấu trúc đó.

Đoạn `CREATE` chỉ thêm đường từ An tới nơi sinh rồi tới Việt Nam. Query bên dưới còn giả định graph đã có edge `LIVES_IN` cùng các địa điểm `WITHIN` cần thiết. Thuộc tính `id` giúp ví dụ khớp với phần `RETURN`; trong ứng dụng, ta phải bảo đảm các edge cùng trỏ đến identity của node đã có thay vì vô tình tạo các node trùng tên.

~~~cypher
MATCH
  (person:Person)-[:BORN_IN]->(birth)-[:WITHIN*0..]->(country:Location),
  (person)-[:LIVES_IN]->(home)-[:WITHIN*0..]->(continent:Location)
WHERE country.name = 'Việt Nam'
  AND continent.name = 'Châu Âu'
RETURN DISTINCT person.id, person.name
~~~

Đọc từ trái sang phải: tìm một node `Person`; từ node đó đi theo `BORN_IN` tới nơi sinh; rồi lần theo không hoặc nhiều `WITHIN` tới một node địa điểm có tên Việt Nam. Cùng `person` đó phải có đường `LIVES_IN` tới nơi đang sống, sau đó có thể lần theo các `WITHIN` tới châu Âu.

Cypher làm cho pattern nhiều bước dễ nhìn vì các biến và mũi tên nằm ngay trong query. Dấu ngoặc vuông mô tả edge; dấu ngoặc tròn mô tả node. Tên biến chỉ giúp gắn các phần của pattern trong query, còn identity thực sự nằm trong dữ liệu. Nếu có nhiều đường phù hợp, query có thể tạo nhiều dòng; `DISTINCT` ở đây yêu cầu mỗi identity người chỉ xuất hiện một lần. Khi cần giữ từng đường riêng, không nên loại trùng như vậy. Cypher là một trong nhiều ngôn ngữ graph; Gremlin, GSQL và PGQL là các ví dụ khác, với cú pháp và cách thực thi cần xem theo sản phẩm.

DDIA 2 ghi nhận GQL, một ngôn ngữ truy vấn graph dựa trên Cypher và được ISO/IEC công bố năm 2024. Tại thời điểm sách xuất bản, tiêu chuẩn này chưa được áp dụng rộng rãi. Một chuẩn chung có thể giúp các hệ thống thống nhất cú pháp, nhưng không chứng minh một database cụ thể đã hỗ trợ đầy đủ; hãy kiểm tra phiên bản và phạm vi triển khai của engine.

## Ba cách biểu diễn gần nhau nhưng khác trọng tâm

### Property graph

Property graph tách node và edge thành hai loại thành phần. Edge có thể mang nhãn, hướng, identity và thuộc tính; node có nhãn và thuộc tính. Cách này làm rõ rằng `LIVES_IN` là quan hệ nối hai thực thể, còn `name = "Lyon"` là thuộc tính của một thực thể.

### Triple store và RDF

Triple store biểu diễn phát biểu thành bộ ba **subject–predicate–object**: chủ thể, vị từ và đối tượng. Khả năng biểu đạt của triple store nhìn chung gần với property graph, nhưng các thành phần được gọi và viết theo cách khác. Cùng một thông tin có thể viết như sau:

~~~text
(person:An, bornIn, place:DaNang)
(place:DaNang, within, location:VietNam)
(person:An, name, "An")
~~~

Subject là thực thể đang được nói tới. Predicate mô tả quan hệ hoặc thuộc tính. Object có thể là một giá trị như chuỗi `"An"` hoặc một thực thể khác như `place:DaNang`. Vì vậy, triple store thường dùng cùng cấu trúc predicate cho cả quan hệ giữa hai thực thể và thuộc tính có giá trị đơn giản; property graph biểu diễn edge và property thành hai khái niệm riêng hơn.

**Turtle** là một cách viết RDF gọn, trong đó có thể gom nhiều predicate của cùng một subject:

~~~turtle
@prefix ex: <urn:example:> .

ex:An a ex:Person ;
  ex:name "An" ;
  ex:bornIn ex:DaNang ;
  ex:livesIn ex:Lyon .

ex:DaNang a ex:Location ;
  ex:name "Đà Nẵng" ;
  ex:within ex:vietNam .

ex:vietNam a ex:Location ;
  ex:name "Việt Nam" .

ex:Lyon a ex:Location ;
  ex:name "Lyon" ;
  ex:within ex:France .

ex:France a ex:Location ;
  ex:within ex:europe .

ex:europe a ex:Location ;
  ex:name "Châu Âu" .
~~~

Trong Turtle, `a` là cách viết gọn cho quan hệ kiểu `rdf:type`, dấu `;` giữ nguyên subject để viết thêm predicate, còn dấu `.` kết thúc các phát biểu của subject đó. RDF cũng có thể được mã hóa thành XML; dưới đây là một phần cùng dữ liệu, biểu diễn `An` bằng các phần tử lồng nhau:

~~~xml
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
         xmlns:ex="urn:example:">
  <rdf:Description rdf:about="urn:example:An">
    <rdf:type rdf:resource="urn:example:Person"/>
    <ex:name>An</ex:name>
    <ex:bornIn rdf:resource="urn:example:DaNang"/>
    <ex:livesIn rdf:resource="urn:example:Lyon"/>
  </rdf:Description>
</rdf:RDF>
~~~

Cùng một dữ liệu graph được viết bằng định dạng khác, chứ không trở thành mô hình mới. Công cụ như Apache Jena có thể chuyển đổi giữa các dạng mã hóa này.

RDF (*Resource Description Framework*) là một mô hình dữ liệu được dùng cho các triple. Các định danh dạng URI (*Uniform Resource Identifier*) thường giúp phân biệt thực thể và predicate giữa những bộ dữ liệu khác nhau: `.../city/42` và `.../company/42` không bị nhầm chỉ vì cùng có tên số 42. Predicate có thể là URI dài như `http://example.org/geo#within`, nhờ vậy từ `within` của dataset này không đụng với từ trùng tên ở dataset khác. URI dùng làm định danh không nhất thiết phải mở được như một trang web; trong RDF, nó có thể chỉ là một cái tên có phạm vi toàn cục. Namespace giúp viết gọn URI mà vẫn giữ định danh đầy đủ. RDF cũng có thể dùng node trống (*blank node*) cho một thực thể chưa gắn URI; nhãn cục bộ của node này không nên được coi là identity toàn cục, ổn định qua các bộ dữ liệu.

RDF được thúc đẩy một phần bởi ý tưởng Semantic Web: công bố dữ liệu theo cách máy có thể đọc và nối với dữ liệu khác. Tầm nhìn ban đầu không trở thành một web thống nhất như kỳ vọng, nhưng một số cách dùng liên quan vẫn còn—như JSON-LD, Facebook Open Graph, dữ liệu liên kết, từ vựng y sinh, knowledge graph Wikidata và vocabularies của Schema.org. Đây là bối cảnh sử dụng, không phải điều kiện để mọi ứng dụng cần RDF.

Một hệ thống gọi là triple store có thể lưu thêm metadata ngoài ba thành phần. DDIA nêu AWS Neptune có thể gắn graph ID để tạo quad; Datomic có thể thêm transaction ID và một cờ boolean biểu diễn thao tác xóa, thành bộ năm giá trị. Đây là ví dụ phụ thuộc sản phẩm. Tên “triple” nói về cấu trúc phát biểu cốt lõi, không nhất thiết số cột vật lý chính xác trong mọi engine.

### SPARQL

SPARQL truy vấn dữ liệu RDF bằng cách ghép các graph pattern. Vì RDF dùng predicate cho cả thuộc tính lẫn quan hệ nối node, ta có thể khớp thuộc tính bằng cùng kiểu pattern, chẳng hạn `?place ex:name "Việt Nam"`. Một query rút gọn cho bài toán trên có thể trông như:

~~~sparql
PREFIX ex: <urn:example:>
SELECT DISTINCT ?person WHERE {
  ?person ex:bornIn/ex:within* ex:vietNam .
  ?person ex:livesIn/ex:within* ex:europe .
}
~~~

Mỗi dòng trong phần `WHERE` là một pattern cần cùng khớp với dữ liệu. Dấu `/` ghép các quan hệ theo thứ tự; `*` cho phép lặp quan hệ `within` không hoặc nhiều lần. SPARQL dùng biến có dấu `?`, còn Cypher thường gắn tên biến trực tiếp với pattern node. Chẳng hạn, đường Cypher `(person)-[:BORN_IN]->()-[:WITHIN*0..]->(place)` tương ứng với pattern SPARQL `?person ex:bornIn/ex:within* ?place`: một cạnh `bornIn`, rồi không hoặc nhiều cạnh `within`.

SPARQL là tên viết tắt của *SPARQL Protocol and RDF Query Language*. Nó kế thừa cách ghép pattern trên dữ liệu RDF; predicate vừa có thể nói về thuộc tính, vừa có thể chỉ tới node khác. Vì vậy, query có thể lần một path mà không cần biến mọi quan hệ thành một kiểu cú pháp riêng. DDIA nêu các ví dụ engine hỗ trợ SPARQL gồm Amazon Neptune, AllegroGraph, Blazegraph, OpenLink Virtuoso và Apache Jena; mức hỗ trợ và phiên bản cần kiểm tra theo sản phẩm.

## Datalog: dùng luật đệ quy để suy ra quan hệ

Datalog có trước Cypher và SPARQL; ngôn ngữ này hình thành từ nghiên cứu học thuật trong thập niên 1980. DDIA mô tả nó như một tập con của Prolog: thay vì viết chương trình tổng quát theo từng bước, ta nêu facts và luật để engine suy ra kết quả. Datalog chưa phổ biến trong các database chính thống, nhưng được dùng bởi một số hệ chuyên biệt như Datomic, LogicBlox, CozoDB và LinkedIn Liquid. Nó không đòi hỏi một graph database: mô hình nền là quan hệ, còn truy vấn đệ quy là lý do nó hữu ích khi lần theo graph.

Dữ liệu gốc của Datalog gồm các **fact**; mỗi fact tương ứng với một dòng trong quan hệ. Ví dụ, `within(3, 2)` là một dòng trong bảng `within(child_id, parent_id)`, còn `born_in(17, 3)` nói người có ID 17 sinh ở địa điểm ID 3. Từ những fact này, ta có thể viết luật tạo ra quan hệ mới:

~~~text
location(2, "Việt Nam", "country").
location(3, "Đà Nẵng", "city").
location(4, "Châu Á", "continent").
location(40, "Châu Âu", "continent").
location(41, "Pháp", "country").
location(42, "Lyon", "city").
person(17, "An").
within(3, 2).
within(2, 4).
within(42, 41).
within(41, 40).
born_in(17, 3).
lives_in(17, 42).
~~~

Ở đây, `within(child, parent)` giữ đúng chiều của edge: Đà Nẵng nằm trong Việt Nam, không phải ngược lại. ID giúp các fact liên kết với nhau mà không dùng tên hiển thị làm identity.

~~~text
within_path(Place, Place) :- location(Place, PlaceName, Kind).
within_path(Place, Ancestor) :-
    within(Place, Parent),
    within_path(Parent, Ancestor).

born_in_area(Person, Area) :-
    born_in(Person, Place),
    within_path(Place, Area).

qualifies(Person) :-
    born_in_area(Person, 2),
    lives_in(Person, Home),
    within_path(Home, 40).
~~~

Phần bên trái `:-` là kết quả được suy ra; phần bên phải nêu các điều kiện phải khớp. Hai luật đầu tiên định nghĩa quan hệ `within_path`: một địa điểm nằm trong chính nó; nếu nó nằm trong Parent, và Parent có đường tới Ancestor, thì địa điểm đó cũng tới Ancestor. Luật tự gọi lại chính nó nên biểu diễn được đường có độ sâu tùy ý.

Với các fact trên, `location(2, "Việt Nam", "country")` cho phép luật nền suy ra `within_path(2, 2)`. Sau đó `within(3, 2)` cho phép suy ra `within_path(3, 2)`, rồi `within(2, 4)` cho ra `within_path(3, 4)`. Vì vậy, fact `born_in(17, 3)` chứng minh người 17 sinh trong Việt Nam. Tương tự, các fact về Lyon, Pháp và châu Âu suy ra `within_path(42, 40)`; kết hợp với `lives_in(17, 42)`, luật cuối suy ra `qualifies(17)`. ID 17 là An trong bảng `person`.

Ta có thể hiểu `within_path` như một quan hệ dẫn xuất, gần với một view được suy ra từ các bảng gốc. Datalog chia câu hỏi thành những luật nhỏ có thể tái sử dụng; Cypher/SPARQL thường mô tả pattern cần tìm trực tiếp hơn.

### Datalog tạo quan hệ dẫn xuất từng bước

Một rule có dạng `kết_quả :- điều_kiện`. Phần trước `:-` cho biết tên và các cột của quan hệ sẽ được suy ra; phần sau nêu những fact hoặc quan hệ khác phải khớp. Biến được gán giá trị từ các dòng khớp bên phải, rồi các giá trị ấy tạo thành dòng mới bên trái. Nếu thiếu một điều kiện, rule chưa áp dụng được. Quan hệ dẫn xuất hoạt động như bảng ảo: không cần được lưu thành bảng gốc nhưng có thể được dùng trong rule và query khác.

Với graph mẫu, một đường suy diễn có thể diễn ra như sau:

| Lượt | Fact và rule khớp | Quan hệ dẫn xuất |
| --- | --- | --- |
| 1 | Địa điểm có ID `2` là Việt Nam; rule nền cho biết mỗi địa điểm nằm trong chính nó | `within_path(2, 2)` |
| 2 | `within(3, 2)` kết hợp với `within_path(2, 2)` | `within_path(3, 2)` |
| 3 | `within(2, 4)` và `within_path(4, 4)` | `within_path(2, 4)` |
| 4 | `within(3, 2)` kết hợp với `within_path(2, 4)` | `within_path(3, 4)` |
| 5 | Lyon `42` nằm trong Pháp `41`, Pháp nằm trong châu Âu `40` | `within_path(42, 40)` |
| 6 | An sinh ở địa điểm `3`, sống tại `42`, và hai đường dẫn ở trên đã có | `born_in_area(17, 2)` rồi `qualifies(17)` |

Hai rule `within_path` gọi lại chính quan hệ mà chúng đang định nghĩa. Nhờ vậy, cùng một quy tắc có thể tìm đường qua một cấp hoặc nhiều cấp; thay đổi số cấp địa lý không đòi hỏi viết thêm một rule cho từng độ sâu. Khi quan hệ dẫn xuất `qualifies` được hỏi, Datalog trả lại cùng người thỏa điều kiện như query Cypher và SPARQL trước đó. Một cách giải thích Datalog là xem các rule như những hàm nhỏ có thể gọi lẫn nhau; rule đệ quy tạo nên phép duyệt graph. Datalog thuộc họ ngôn ngữ logic và được sách mô tả là một phần của Prolog. Đây là một trace minh họa, không phải cam kết engine luôn thực thi theo đúng thứ tự các dòng trong bảng. Cú pháp và cách đánh giá rule phụ thuộc triển khai.

## SQL đệ quy: cùng ý tưởng đi qua edge table

Nếu graph được lưu trong hai bảng quan hệ, SQL vẫn có thể lần theo số bước thay đổi bằng **recursive common table expression** (CTE). Ví dụ dưới đây bắt đầu ở Việt Nam và châu Âu, rồi mở rộng từng tập để tìm các địa điểm nằm bên dưới mỗi node gốc. Edge `WITHIN` đi từ địa điểm con tới cha, nên query lần ngược edge để mở rộng xuống các thành phố, tỉnh và vùng.

~~~sql
WITH RECURSIVE
within_vietnam(vertex_id) AS (
  SELECT vertex_id
  FROM vertices
  WHERE label = 'Location' AND name = 'Việt Nam'

  UNION

  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_vietnam AS parent
    ON edge.head_vertex = parent.vertex_id
  WHERE edge.label = 'WITHIN'
),
within_europe(vertex_id) AS (
  SELECT vertex_id
  FROM vertices
  WHERE label = 'Location' AND name = 'Châu Âu'

  UNION

  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_europe AS parent
    ON edge.head_vertex = parent.vertex_id
  WHERE edge.label = 'WITHIN'
),
born_in_vietnam(person_id) AS (
  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_vietnam AS place
    ON edge.head_vertex = place.vertex_id
  WHERE edge.label = 'BORN_IN'
),
lives_in_europe(person_id) AS (
  SELECT edge.tail_vertex
  FROM edges AS edge
  JOIN within_europe AS place
    ON edge.head_vertex = place.vertex_id
  WHERE edge.label = 'LIVES_IN'
)
SELECT person.vertex_id, person.name
FROM vertices AS person
JOIN born_in_vietnam AS born ON born.person_id = person.vertex_id
JOIN lives_in_europe AS lives ON lives.person_id = person.vertex_id
WHERE person.label = 'Person';
~~~

Phần đầu của mỗi CTE địa điểm là **anchor**: nó bắt đầu từ node gốc Việt Nam hoặc châu Âu. Vì edge lưu theo chiều con → cha, phần đệ quy nối các node trong tập hiện tại với `head_vertex`, rồi thêm `tail_vertex`—các địa điểm con. Khi không còn địa điểm mới, tập đã mở rộng xong. Hai CTE tiếp theo dùng tập đó để tìm người sinh trong Việt Nam và người sống ở châu Âu; JOIN cuối chỉ giữ người xuất hiện trong cả hai tập.

`UNION` ở đây tạo tập kết quả không lặp. Mỗi vòng recursive CTE dùng các dòng vừa tìm được để mở rộng tập tiếp theo, rồi dừng khi không còn địa điểm mới. Vì CTE chỉ giữ identity địa điểm, cùng một ID không được thêm mãi khi graph có chu trình; nếu giữ cả đường đi trong cột, những đường khác nhau có thể vẫn tạo ra các dòng khác nhau và cần điều kiện dừng riêng. Ví dụ SQL dài hơn pattern graph: sách so sánh query Cypher bốn dòng với bản SQL 31 dòng của họ. Độ ngắn là lợi thế diễn đạt, không chứng minh query graph chạy nhanh hơn. Oracle `CONNECT BY` là một extension khác để truy vấn phân cấp; nó không đồng nghĩa với cú pháp recursive CTE. Cú pháp và cách truy vấn đệ quy thay đổi theo engine, nên ví dụ này giải thích cấu trúc relational và chưa được chạy trên một hệ cụ thể.

## Chu trình, đường lặp và điều kiện dừng

Trong ví dụ địa lý, `WITHIN` nên tạo hệ phân cấp không chu trình. Nhưng graph nói chung có thể chứa chu trình hợp lệ: bạn bè biết nhau hai chiều; tuyến đường có thể quay về điểm xuất phát. Truy vấn reachability cần quyết định liệu nó muốn:

- Tìm node nào có thể tới được, chỉ một lần mỗi node.
- Liệt kê mọi đường đi, kể cả nhiều đường giữa cùng hai node.
- Tìm đường ngắn nhất theo số cạnh hay theo trọng số.
- Giới hạn độ sâu hoặc cấm một đường đi lặp lại node.

Các câu hỏi này không cho cùng một kết quả. Một CTE dùng `UNION` trên cặp identity có thể khử những cặp đã gặp khi chỉ cần reachability trong miền hữu hạn; `UNION ALL` hoặc việc giữ cả đường đi có thể sinh lại node nhiều lần qua chu trình. Khi cần liệt kê path, ta phải theo dõi node đã thăm hoặc đặt điều kiện dừng phù hợp. Engine có thể hỗ trợ syntax và chiến lược khác nhau; hãy kiểm tra hành vi cụ thể, không dựa vào tên “recursive” để mặc định query an toàn.

Các engine còn có cơ chế riêng để bảo vệ việc chạy: PostgreSQL 18 có mệnh đề `CYCLE` để đánh dấu chu trình; MySQL 8.4 có giới hạn độ sâu đệ quy và giới hạn thời gian query. Các giới hạn này giúp dừng một truy vấn vượt mức, nhưng không thay cho việc quyết định query cần reachability hay cần giữ từng path. Với `UNION`, cũng phải chọn đúng các cột identity để khử trùng lặp: nếu mỗi dòng còn chứa đường đi khác nhau, hai lần đến cùng node vẫn là hai dòng khác nhau.

Nếu cần đường ngắn nhất trong graph không trọng số, breadth-first search (BFS, tìm kiếm theo chiều rộng) thường mở rộng theo từng lớp khoảng cách; depth-first search (DFS, tìm kiếm theo chiều sâu) đi sâu theo một nhánh trước. Nhưng ngôn ngữ truy vấn không nhất thiết hứa thứ tự thăm cụ thể. Hãy diễn đạt đúng kết quả cần tìm, rồi xem database có primitive, optimizer và giới hạn tài nguyên phù hợp hay không.

## Chọn mô hình và ngôn ngữ theo hình dạng câu hỏi

Graph hữu ích khi nhiều loại entity được nối theo nhiều kiểu quan hệ, cấu trúc thay đổi theo miền dữ liệu, và câu hỏi cần đi qua đường có độ dài không biết trước. Mô hình quan hệ vẫn có thể lưu graph bằng bảng `vertices`/`edges` và truy vấn đệ quy; ưu điểm của graph query language thường là cách diễn đạt pattern trực tiếp và gọn hơn. Đổi lại, team phải hiểu identity, cạnh, traversal, chu trình và hành vi truy vấn của engine graph.

Không phải query nhiều bước nào cũng cần graph store riêng. Nếu số quan hệ cố định và query ổn định, JOIN thông thường có thể dễ kiểm soát hơn. Nếu cần recursion nhưng phần còn lại đã ở relational database, recursive CTE hoặc một ngôn ngữ luật có thể đủ. Hãy so sánh số ứng viên được duyệt, fan-out ở mỗi bước, index cần thiết, số bản sao đường đi và cách giữ dữ liệu nhất quán. Logical graph không đảm bảo physical engine có thể theo cạnh hiệu quả.

Tên **GraphQL** dễ gây nhầm: mục GraphQL được DDIA bàn ngay sau các graph query language, nhưng đó là ngôn ngữ để client yêu cầu hình dạng dữ liệu qua API, không phải mô hình database graph hay ngôn ngữ traversal được giải thích ở đây. Phần thiết kế API nằm ngoài phạm vi bài học database này.

## Tự kiểm tra

**Vì sao edge `WITHIN` cần hướng?** Vì dữ liệu nói địa điểm con nằm trong địa điểm cha. Biết Đà Nẵng thuộc Việt Nam không có nghĩa Việt Nam thuộc Đà Nẵng. Khi query cần đi ngược, engine phải tìm incoming edge hoặc dùng index phù hợp.

**Vì sao query địa điểm cần độ dài đường thay đổi?** Một nơi có thể được mô tả là thành phố, tỉnh, bang hay quốc gia; số cấp `WITHIN` tới vùng mục tiêu không cố định. Viết một JOIN cho mỗi cấp sẽ cứng vào một độ sâu cụ thể.

**Datalog có phải graph database không?** Không nhất thiết. Datalog biểu diễn facts bằng các quan hệ và dùng luật, bao gồm luật đệ quy, để suy ra quan hệ dẫn xuất. Ta có thể dùng nó để truy vấn graph-like relationships mà không biến mô hình dữ liệu thành property graph.

**Nếu cùng một người có hai con đường dẫn tới châu Âu, vì sao output có thể bị lặp?** Mỗi đường có thể khớp thành một tổ hợp dòng khác nhau. Nếu câu hỏi muốn mỗi người một lần, khử trùng lặp theo identity của người; nếu cần hiển thị từng đường, phải giữ path identity thay vì `DISTINCT` người.

**Tại sao table `edges` có index ở cả `tail_vertex` và `head_vertex`?** Một truy vấn có thể lần từ node theo cạnh đi ra hoặc đi vào. Index một hướng không tự làm hướng còn lại hiệu quả.

**Khi nào recursive query không kết thúc?** Nếu dữ liệu có chu trình và query tiếp tục sinh mọi đường đi mà không khử trạng thái đã thăm, không giới hạn độ sâu hay đặt điều kiện dừng, nó có thể lặp hoặc tạo quá nhiều kết quả. Cần chọn semantics reachability/path rõ ràng rồi kiểm tra giới hạn của engine.

### Nguồn và phạm vi

- *Designing Data-Intensive Applications*, 2nd ed., chương 3, PDF trang 108–122: graph-like data models, property graphs, edge/node identity và properties, edge table/index hai chiều, giới hạn edge hai đầu, Cypher, SQL recursive CTE, triple store/RDF, SPARQL, Datalog facts/rules, quan hệ dẫn xuất và trace đệ quy trong Examples 3-12 và Figure 3-7.
- Cùng sách, chương 3 Summary, PDF pp.131–132: phần nhắc lại graph query khi đường đi có độ sâu chưa biết; nội dung chi tiết đã được giải thích ở pp.108–122.
- Sau Figure 3-7 về Datalog trên p.122, DDIA 2 PDF pp.122–124 chuyển sang GraphQL; chỉ đọc phần này để xác định ranh giới phạm vi. Nội dung API/client query không được đưa vào bài database.
- Để phân biệt cú pháp recursive CTE theo engine: [PostgreSQL 18 `WITH` queries](https://www.postgresql.org/docs/18/queries-with.html) mô tả `SEARCH`/`CYCLE`; [MySQL 8.4 `WITH` CTE](https://dev.mysql.com/doc/refman/8.4/en/with.html) mô tả recursive member, khử trùng lặp `UNION DISTINCT` và giới hạn đệ quy.
- Chuẩn ngôn ngữ GQL: [ISO/IEC 39075:2024](https://www.iso.org/standard/76120.html). Mức hỗ trợ thực tế tùy phiên bản và sản phẩm.
- Các query là ví dụ giải thích semantics trên graph mẫu, chưa được chạy trên database engine. Cú pháp property graph, RDF, Datalog và recursive SQL có khác biệt theo sản phẩm/phiên bản; hãy điều chỉnh và kiểm tra theo engine cụ thể trước khi dùng trong hệ thống thật.

---
title: "Số học thuật toán IV: phi Euler, Möbius và hàm nhân tính"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/arithmetic-functions"
series: "Toán cho thuật toán"
seriesOrder: 4
tags: ["number-theory", "euler-phi", "mobius", "multiplicative-function"]
description: "Ba cách nhìn vào cấu trúc thừa số nguyên tố và ứng dụng đếm số nguyên tố cùng nhau."
draft: false
updated: 2026-10-28
---

Trong 12 số từ 1 tới 12, những số nào không có ước chung với 12 ngoài 1? Liệt kê được `1,5,7,11`, tức bốn số. Khi n lớn hoặc có nhiều truy vấn, ta muốn đếm bằng cấu trúc prime của n thay vì chạy gcd với từng ứng viên. Phi Euler làm việc đó; Möbius đi thêm một bước, giúp gỡ những tổng đang đếm qua các ước chung.

Bài này giả định bạn đã biết phân tích thừa số và bao hàm–loại trừ cơ bản. Ta sẽ dùng lại hai ý ấy để giải thích công thức, không coi các ký hiệu φ,μ như những bảng giá trị phải học thuộc.

## Hàm nhân tính tận dụng phần độc lập trong phân tích prime

Hàm số học gán một giá trị cho mỗi số nguyên dương. Hàm f là nhân tính nếu `f(ab)=f(a)f(b)` khi gcd(a,b)=1, với quy ước thông thường f(1)=1. Hai số nguyên tố cùng nhau không chia sẻ prime, nên biết f trên từng lũy thừa prime đủ để ghép f(n).

Điều kiện gcd không phải trang trí. Hàm số ước d có `d(2)=2`, nhưng `d(4)=3`, không bằng `d(2)d(2)=4`; khi hai phần cùng chứa prime 2, số mũ phải gộp trước. d và tổng ước σ đã học đều nhân tính, nhưng không nhân tính hoàn toàn trên mọi cặp số. Hàm **nhân tính hoàn toàn** đòi hỏi `f(ab)=f(a)f(b)` với mọi a,b, kể cả khi chúng có ước chung; chẳng hạn `f(n)=n^k` có tính chất này.

## Tích chập Dirichlet gom các tổng trên ước

Với hai hàm số học f,g, định nghĩa tích chập Dirichlet:

`(f*g)(n)=Σ_{d|n} f(d)g(n/d)`.

Mỗi ước d được ghép với phần còn lại `n/d`. Chẳng hạn:

`(f*g)(6)=f(1)g(6)+f(2)g(3)+f(3)g(2)+f(6)g(1)`.

Gọi `u(n)=1` là hàm luôn bằng 1, `id(n)=n`, và `ε(n)=1` khi n=1, bằng 0 khi n>1. Khi đó:

| Quan hệ | Vì sao đúng |
| --- | --- |
| `d=u*u` | Mỗi ước đóng góp một số hạng bằng 1, nên tổng đếm số ước. |
| `σ=id*u` | Mỗi ước d đóng góp chính giá trị d, nên tổng là tổng các ước. |
| `ε*f=f` | Chỉ ước 1 tạo số hạng khác 0. |

Ví dụ `(u*u)(6)=1+1+1+1=4`, vì các ước của 6 là 1,2,3,6. Tích chập giao hoán vì có thể đổi d thành n/d; nó kết hợp vì cả hai cách đặt ngoặc đều gom các phân tích `n=a·b·c`. Nếu f và g nhân tính thì `f*g` cũng nhân tính: khi hai đầu vào nguyên tố cùng nhau, mỗi ước của tích tách duy nhất thành một ước của mỗi đầu vào. Ta sẽ dùng các tính chất này để nhìn Möbius như phần tử đảo của u.

## Phi Euler: loại số có chung prime với n

`φ(n)` đếm x trong [1,n] thỏa gcd(x,n)=1. Đối với n=12, số bị loại là bội của 2 hoặc 3. Có 6 bội của 2 và 4 bội của 3, nhưng hai bội của 6 bị đếm hai lần. Vậy còn `12−6−4+2=4` số.

Với `n=∏p_i^a_i`, mọi prime p_i chia n nên trong 1..n có đúng n/p_i bội của nó. Giao các tập bội cũng đếm được chính xác vì tích các prime phân biệt chia n. Bao hàm–loại trừ gom thành

`φ(n)=n·∏_{p|n}(1−1/p)`.

Đây là phép đếm chính xác trên một chu kỳ chia hết phù hợp, không cần giả định xác suất độc lập mơ hồ. Chỉ dùng mỗi prime **phân biệt** một lần. Khi tính bằng số nguyên, khởi tạo result=n rồi cập nhật `result=result/p*(p−1)` cho mỗi p. Phép chia trước tránh dùng số thực và giảm nguy cơ tràn so với nhân trước, nhưng vẫn phải chọn kiểu theo miền.

```note-visualization
{"id":"totient","preset":"normal"}
```

Với n=30, loại các prime 2,3,5 cho `30·1/2·2/3·4/5=8`. Với n=1, chỉ có số 1 và gcd(1,1)=1, nên φ(1)=1. Từ công thức lũy thừa prime, `φ(p^a)=p^a−p^(a−1)`; ghép các prime khác nhau cho thấy φ nhân tính.

### Phi nối với lũy thừa, nhưng cần đúng giả định

Với modulus n≥2, định lý Euler nói nếu gcd(a,n)=1 thì `a^φ(n)≡1 (mod n)`. Vì vậy `a^(φ(n)−1)` là một nghịch đảo modulo n. Nếu a có prime chung với n, bước ấy mất cơ sở: chẳng hạn 2 modulo 4 không thể có nghịch đảo.

Tính phi của một số thường cần phân tích prime trước. Để tìm một nghịch đảo, Extended Euclid thường tránh được công đoạn ấy; dùng định lý Euler khi φ đã biết hoặc nó phù hợp với bài toán, không coi đây là cách nhanh nhất mặc định.

## Möbius: các dấu cần thiết để loại đếm trùng

Định nghĩa `μ(1)=1`; nếu n có thừa số bình phương prime thì μ(n)=0; nếu n là tích k prime phân biệt thì `μ(n)=(-1)^k`. Vì vậy μ(6)=1, μ(12)=0 và μ(30)=−1.

Xét tổng μ trên mọi ước của n. Những ước chứa bình phương đóng góp 0. Mỗi ước còn lại tương ứng một tập con prime của n và mang dấu theo kích thước tập ấy. Nếu n có k prime phân biệt, tổng là `(1−1)^k`: bằng 0 khi n>1, bằng 1 khi n=1. Chính tổng này đóng vai trò công tắc nhận biết “ước chung bằng 1”.

```note-visualization
{"id":"mobius","preset":"normal"}
```

Với n=12, các ước 1,2,3,4,6,12 có μ lần lượt 1,−1,−1,0,1,0; tổng bằng 0. Ta thấy các số chứa bình phương bị bỏ, còn bốn tập con của {2,3} triệt tiêu nhau. Viết bằng tích chập, điều đó là `μ*u=ε`: tổng bằng 1 tại n=1 và bằng 0 với mọi n>1. Nói cách khác, μ là hàm đảo của u dưới phép tích chập.

## Đảo một tổng trên ước

Giả sử `F(n)=Σ_{d|n}f(d)`, tức `F=f*u`. Nhờ tính kết hợp và giao hoán của tích chập, cùng `μ*u=ε`, ta có

`f(n)=Σ_{d|n}μ(d)F(n/d)`.

Thật vậy, ở dạng hàm, `μ*F=μ*(f*u)=(μ*u)*f=ε*f=f`. Tính chất ε chỉ giữ lại đúng giá trị tại n; viết thành tổng sẽ cho công thức phía trên. Đổi biến d thành n/d cũng thu được dạng tương đương `f(n)=Σ_{d|n}μ(n/d)F(d)`.

Đó là Möbius inversion: gỡ phép cộng qua các ước. Một ví dụ quan trọng là `φ*u=id`, tức `Σ_{d|n}φ(d)=n`. Để thấy vì sao, nhóm các số 1..n theo gcd của chúng với n. Nếu một nhóm có gcd g, viết mỗi số trong nhóm là `g·y`; các y hợp lệ được đếm bởi `φ(n/g)`. Vì g chạy qua mọi ước của n, tổng kích thước các nhóm là `Σ_{d|n}φ(d)=n`. Với n=6, các nhóm có kích thước 1,1,2,2 cho tổng 6. Đảo tổng cho `φ(6)=Σ_{d|6}μ(d)(6/d)=6−3−2+1=2`.

Mục tiêu không phải tính riêng φ(6) nhanh hơn công thức prime. Đảo tổng giúp biến một bài đếm qua nhiều ước thành biểu thức dễ tiền xử lý hoặc gom nhóm.

### Đếm cặp nguyên tố cùng nhau

Với `1≤a≤A,1≤b≤B`, mỗi cặp đóng góp `Σ_{d|gcd(a,b)}μ(d)`: bằng 1 nếu gcd=1 và 0 nếu không. Đổi thứ tự cộng cho

`Σ_{d=1}^{min(A,B)} μ(d)⌊A/d⌋⌊B/d⌋`.

Vì có ⌊A/d⌋ lựa chọn a chia hết cho d và tương tự cho b, công thức còn lại rất cụ thể. Ví dụ A=B=3 cho `9−1−1=7`: trong chín cặp, chỉ (2,2) và (3,3) không nguyên tố cùng nhau. Không cần kiểm tra gcd riêng của từng cặp sau khi đã có bảng μ.

## Một số hay cả miền số?

Nếu chỉ cần φ(n), phân tích n rồi áp công thức là đủ. Với nhiều truy vấn tới N, sàng tuyến tính có thể tính đồng thời ước nguyên tố nhỏ nhất `lp`, φ và μ. Khởi tạo `φ(1)=μ(1)=1`, rồi duyệt i từ 2 tới N. Nếu `lp[i]=0`, i là prime mới: đặt `lp[i]=i`, `φ(i)=i−1`, `μ(i)=−1`, rồi thêm i vào danh sách prime.

Với mỗi prime p theo thứ tự tăng dần, chỉ sinh `x=i·p` khi `p≤lp[i]` và `i≤N/p`. Điều kiện thứ hai vừa giữ x trong miền vừa tránh tràn khi kiểm tra tích. Sau đó cập nhật:

```text
lp[x] = p
if p == lp[i]:       # p đã chia i; số mũ của p tăng thêm một
    φ[x] = p * φ[i]
    μ[x] = 0
    break
else:                # p nhỏ hơn prime nhỏ nhất của i, nên gcd(i,p)=1
    φ[x] = (p - 1) * φ[i]
    μ[x] = -μ[i]
```

Ví dụ, `15=3·5` có `lp[15]=3`, `φ(15)=8`, `μ(15)=1`. Chọn p=2, nhỏ hơn `lp[15]`, tạo `30`: các thừa số nguyên tố mới độc lập nên `φ(30)=(2−1)·8=8`, `μ(30)=−1`. Nếu chọn p=3, ta lặp lại prime 3 để tạo `45`: `φ(45)=3·8=24`, còn `μ(45)=0` vì 45 chứa bình phương 3.

Mỗi hợp số x được tạo đúng một lần: viết `x=p·i` với p là prime nhỏ nhất của x. Khi đó p không lớn hơn `lp[i]`, nên vòng lặp tại i sẽ tạo x; không prime khác có thể tạo cùng x theo quy tắc này. Vì vậy tổng số lượt sinh hợp số là O(N), và toàn bộ thuật toán chạy O(N) thời gian. Các mảng `lp`, φ, μ cùng danh sách prime cần O(N) bộ nhớ. Đổi lại, cách này thường tốn bộ nhớ hơn sàng Eratosthenes; nếu chỉ cần danh sách prime, sàng cổ điển thường là lựa chọn gọn hơn.

## Tự thử

1. Tính φ(30), μ(30), và giải thích vì sao d(4) không bằng d(2)².
2. Viết tổng μ trên các ước của 12.
3. Trong công thức cặp, vì sao một cặp có gcd=6 đóng góp 0?

**Đối chiếu:** (1) φ=8, μ=−1; hai thừa số 2 không nguyên tố cùng nhau nên không được tách hàm nhân tính. (2) `1−1−1+0+1+0=0`. (3) Nó góp μ(1)+μ(2)+μ(3)+μ(6)=1−1−1+1=0, đúng mục tiêu chỉ đếm gcd=1.

## Tài liệu

[MIT 18.781 — Arithmetic Functions, Lecture 13](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/78999710b03885ac22452548aaa2bceb_MIT18_781S12_lec13.pdf) trình bày hàm nhân tính, tích chập, các tổng trên ước và Möbius. [Lecture 14 — Möbius Inversion Formula](https://ocw.mit.edu/courses/18-781-theory-of-numbers-spring-2012/a97051320da973caebacda06c3a74eac_MIT18_781S12_lec14.pdf) dẫn xuất công thức đảo. Phần hiện thực sàng dựa thêm trên [Linear Sieve — CP-Algorithms](https://cp-algorithms.com/algebra/prime-sieve-linear.html).

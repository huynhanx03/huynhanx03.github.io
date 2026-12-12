---
title: "Lossless compression: RLE, Huffman, and LZ"
category: "Data Structures & Algorithms"
kind: "guide"
difficulty: "advanced"
translationKey: "data-structures-algorithms/data-compression"
series: "Advanced DSA"
seriesOrder: 21
tags: ["compression", "rle", "huffman", "lz", "prefix-code"]
description: "Understand three kinds of redundancy and the information a decoder needs to reconstruct the original bytes."
draft: false
updated: 2026-10-28
---

`AAAAABBC` has eight symbols, but its start can be described as “five As.” Another text may have few long runs yet strongly uneven symbol frequencies, or repeated phrases. These kinds of redundancy motivate RLE, Huffman, and Lempel–Ziv methods.

Lossless compression must reconstruct **exactly the original byte sequence**. Consider both encoder and decoder. A short representation without record boundaries, code tables, or an end condition is not a complete codec.

## Not every input can get shorter

Suppose every n-bit string receives a uniquely decodable code shorter than n bits. There are 2^n inputs but only 2^n−1 strings of lengths zero through n−1, insufficient for an injective assignment. A codec can compress suitable data well while leaving other inputs unchanged or larger through headers.

This counting argument clarifies compression-ratio claims: which data, size, and metadata are included? It does not prevent effective compression of real structured data.

## Entropy sets a reference point for frequency-based codes

Let `p_i` be the probability of symbol i. Entropy `H=Σ p_i log₂(1/p_i)` measures average information under that probability model, in bits per symbol. For A:5, B:2, C:1, the estimated probabilities are `p=(5/8,2/8,1/8)` and `H≈1.299` bits per symbol.

When each symbol is encoded separately with a binary prefix code, the average length `L=Σp_iℓ_i` cannot be below H. Huffman is optimal within that prefix-code class and, when at least two symbols have positive probability, `H≤L<H+1`. The table A=0, B=11, C=10 gives L=11/8=1.375 bits per symbol: close to H, but this is payload alone; tables, lengths, and padding still cost space.

The model matters. If the next symbol depends strongly on previous symbols, individual frequencies miss that information. Context or block codes can exploit dependencies; LZ finds repeated substrings without knowing their probabilities in advance. Practical codecs often combine stages for this reason.

## RLE describes runs rather than individual symbols

RLE stores runs as (value,count). `AAAAABBC` becomes (A,5),(B,2),(C,1). Scan left to right, extend a count while symbols match, emit the old run upon change, and remember the final run at end of input.

With one byte each for value/count, eight source bytes become six. But `ABABAB` has six runs and becomes twelve bytes. Long runs, rather than merely few symbol types, provide the benefit.

```note-visualization
{"id":"rle-codec","preset":"normal"}
```

Decoding emits count copies from each pair. The format specifies count width, which byte is value, and any escaping. A nonzero one-byte count requires splitting a 300-symbol run, for example (A,255),(A,45). Textual `A5` needs rules separating digit-valued data from count digits.

Encoding scans O(n) input; decoding must pay at least output size. A small encoded input with large counts can expand greatly, so receivers need decompressed-size limits.

## Huffman chooses code lengths by symbol frequency

RLE misses interleaved data with a highly frequent A. Huffman assigns shorter bit codes to frequent symbols and longer ones to rare symbols within prefix-free codes: no code is another's prefix. Reaching a leaf identifies one symbol without separators between codes.

Count frequencies, place leaves in a min-heap, repeatedly combine the two lightest nodes into their summed-weight parent, and reinsert. Label child edges zero/one; root-to-leaf paths become codes.

For A:5,B:2,C:1, merge C,B into weight three, then with A:5. One valid table is A=0,B=11,C=10. Payload costs `5·1+2·2+1·2=11` bits versus sixteen for fixed two-bit coding of three symbol types. Ties or left/right choices may produce different equal-cost codes.

```note-visualization
{"id":"huffman-codec","preset":"normal"}
```

The greedy proof starts from an optimal tree: exchange symbols so the two least frequent occupy deepest sibling leaves without increasing frequency×length. Merge them into one symbol, solve the smaller problem optimally, then split again. Thus Huffman is optimal for prefix codes based on **individual-symbol frequencies**, without capturing all dependencies among symbol sequences.

Counting n bytes costs O(n); constructing a σ-symbol tree with a heap costs O(σ log σ). A single-symbol source needs an explicit code/output-length convention; one leaf alone does not tell the decoder how many copies to emit.

### What does the decoder need besides payload?

Transmit the tree or code lengths under a convention such as canonical Huffman. Canonical codes assign consecutive values to codes of the same length in symbol order; for example, lengths A,B,C,D of (2,1,3,3) yield B=0, A=10, C=110, D=111. Sending lengths is enough for both sides to reconstruct the same table, though the length description itself still costs bits.

The decoder also needs an end condition: a symbol count, valid bit length, or end marker, depending on the format. If padding fills the last byte, omitting this information can make padding look like data. Eleven example bits exclude table and length fields; for an eight-byte file, headers may enlarge the compressed total. Codec cost does not end at codeword lengths.

## LZ reuses previously emitted sequences

Lempel–Ziv exploits repeated substrings. LZ77 tokens can specify a backward distance and length into decoded output, with literals for other symbols. LZ78/LZW use different dictionary/token rules; one window explanation does not define every variant's format.

With output `AB`, a token “back two, copy six” can produce `ABABABAB`. Newly copied bytes become source for subsequent bytes. Overlap is valid, so decoding must copy sequentially under token rules rather than assuming one memcpy from a fully independent source region.

```note-visualization
{"id":"lz77-codec","preset":"normal"}
```

The decoder retains the allowed past window. Naively finding longest matches at the encoder may try many old positions and compare many characters. Hash chains or other indices reduce search work in real implementations at memory/window costs. No single encoder complexity applies to the entire LZ family before choosing match search.

Many formats use LZ to produce tokens and Huffman to encode them. These stages exploit different redundancies rather than competing for one role. Final ratios include window/dictionary, code tables, and headers, especially for small input.

### DEFLATE shows how the stages fit together

DEFLATE divides a stream into blocks. Each block starts with three bits that say whether it is final and select one of three representations: stored, fixed Huffman, or dynamic Huffman. In a dynamic block, the decoder reads code lengths for two tables, literal/length and distance; those lengths are themselves compressed with another Huffman table. The payload then contains literals or `(length,distance)` pairs; symbol 256 ends the block.

A record `(length=5,distance=2)` after output ending in `XY` produces `XYXYX`: distance is measured backward from the current write position, so newly produced bytes can immediately become sources for later bytes. DEFLATE limits backward distance to 32 KiB and match length to 258 bytes; a block may refer to earlier data in the window, including across block boundaries. These are format-specific limits, not requirements of every LZ algorithm.

The three block types show why header costs matter: a small or hard-to-compress block may be cheaper stored; fixed tables avoid sending a code table; dynamic tables help when the token distribution repays the table-description cost. The RFC specifies how a decoder reads each form, while encoder strategies may differ. “Uses Huffman and LZ77” is not enough to implement a compatible decoder; bit order, table representation, distance/length ranges, and end markers are part of the format contract.

Compressed streams are untrusted input. A decoder must reject malformed blocks or invalid distances, check memory limits, and cap total output so a tiny input cannot force it to produce an enormous result. This is a decompression safety condition, not only a performance optimization.

## Try the decoder's perspective

1. What is RLE for AAABCCCC, and do two-byte pairs save space?
2. Why should A occupy depth one for Huffman A:5,B:2,C:1?
3. Why is copying the original two source bytes once insufficient for back-two,length-six after AB?
4. With code A=0,B=11,C=10 and frequencies A:5,B:2,C:1, what is the average payload cost per symbol? Which costs remain?
5. In a dynamic DEFLATE block, which tables must the decoder read before payload, and what does symbol 256 signal?

**Answers:** (1) (A,3),(B,1),(C,4), six rather than eight bytes before headers. (2) A is most frequent; merging the two rarer symbols deeper gives weighted length eleven bits. (3) Six bytes are required, some sourced from bytes produced during copying. (4) `11/8=1.375` bits per symbol; the table description, block header, end information, and padding are not included. (5) A dynamic block sends lengths for the literal/length and distance tables; a third code-length table encodes those lengths. Symbol 256 ends the current block; BFINAL says whether it is the last block. Every answer depends on information the decoder actually receives.

## Reference

[Claude Shannon, “A Mathematical Theory of Communication”](https://doi.org/10.1002/j.1538-7305.1948.tb01338.x), develops entropy and source coding limits. [David Huffman, “A Method for the Construction of Minimum-Redundancy Codes”](https://doi.org/10.1109/JRPROC.1952.273898) presents minimum-redundancy prefix coding from symbol frequencies. [Ziv and Lempel, “A Universal Algorithm for Sequential Data Compression”](https://doi.org/10.1109/TIT.1977.1055714) is the original paper on sequential Lempel–Ziv coding. [RFC 1951 — DEFLATE](https://www.rfc-editor.org/rfc/rfc1951) specifies one concrete format combining LZ77 and Huffman, including blocks, code tables, bit order, and token limits.

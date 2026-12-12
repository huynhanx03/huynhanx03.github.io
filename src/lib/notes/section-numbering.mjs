/**
 * Number the two outline levels without changing the source heading metadata.
 * Leading H3s are roots until a real H2 provides a parent.
 * @template {{ depth: number }} T
 * @param {readonly T[]} headings
 * @returns {(T & { number: string, outlineDepth: 2 | 3 })[]}
 */
export function numberNoteSections(headings) {
  const nextNumber = createNoteSectionNumberer();
  return headings.flatMap((heading) => {
    const result = nextNumber(heading.depth);
    return result ? [{ ...heading, ...result }] : [];
  });
}

export function createNoteSectionNumberer() {
  let section = 0;
  let subsection = 0;
  let hasParent = false;

  return (depth) => {
    if (depth !== 2 && depth !== 3) return undefined;

    if (depth === 2 || !hasParent) {
      section += 1;
      subsection = 0;
      hasParent ||= depth === 2;
      return { number: `${section}.`, outlineDepth: 2 };
    }

    subsection += 1;
    return { number: `${section}.${subsection}.`, outlineDepth: 3 };
  };
}

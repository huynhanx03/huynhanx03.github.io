import { fileURLToPath } from 'node:url';
import { createNoteSectionNumberer } from '../lib/notes/section-numbering.mjs';

/** Adds visual numbering while preserving heading text and IDs for Astro. */
export function noteSectionNumbering({ fileURL }) {
  const path = fileURL?.protocol === 'file:' ? fileURLToPath(fileURL).replaceAll('\\', '/') : '';
  if (!path.includes('/src/content/notes/')) return false;

  const nextNumber = createNoteSectionNumberer();
  return {
    name: 'note-section-numbering',
    element: {
      filter: ['h2', 'h3'],
      visit(node) {
        if (node.properties?.['data-note-numbered']) return;

        const depth = Number(node.tagName[1]);
        const number = nextNumber(depth);
        if (!number) return;

        return {
          ...node,
          properties: { ...node.properties, 'data-note-numbered': true },
          children: [
            {
              type: 'element',
              tagName: 'span',
              properties: {
                className: ['note-section-number'],
                'data-section-number': number.number,
                'data-pagefind-ignore': true,
                ariaHidden: 'true',
              },
              children: [],
            },
            {
              type: 'element',
              tagName: 'span',
              properties: { className: ['note-heading-text'] },
              children: node.children,
            },
          ],
        };
      },
    },
  };
}

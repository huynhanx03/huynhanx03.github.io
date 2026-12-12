import { visualizationCatalog } from '../lib/visualizations/catalog.mjs';
import { fileURLToPath } from 'node:url';

const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** Controlled Markdown embeds; never accept HTML, source code or arbitrary URLs. */
export function noteVisualization() {
  return {
    name: 'note-visualization',
    options: { position: true },
    code(node, context) {
      if (node.lang !== 'note-visualization') return;

      const fail = (message) => {
        const source = context.fileURL?.protocol === 'file:' ? fileURLToPath(context.fileURL) : undefined;
        const line = node.position?.start?.line;
        const location = source ? `${source}${line ? `:${line}` : ''}: ` : '';
        throw new Error(`${location}${message}`);
      };

      let config;
      try {
        config = JSON.parse(node.value);
      } catch {
        fail('note-visualization cần cấu hình JSON hợp lệ.');
      }
      if (!config || typeof config !== 'object' || Array.isArray(config) || typeof config.id !== 'string' || !Object.hasOwn(visualizationCatalog, config.id)) {
        fail('Scenario không được hỗ trợ.');
      }
      const metadata = visualizationCatalog[config.id];
      const preset = config.preset ?? metadata.presets[0].id;
      if (!metadata.presets.some((item) => item.id === preset)) fail('Preset không được hỗ trợ.');
      if (Object.keys(config).some((key) => !['id', 'preset'].includes(key))) {
        fail('Chỉ hỗ trợ id và preset trong cấu hình visualization.');
      }

      const html = `<note-visualization data-scenario="${escape(config.id)}" data-preset="${escape(preset)}" data-pagefind-ignore><div class="nv-fallback"><strong>${escape(metadata.title)} — minh họa tương tác</strong><p>Bật JavaScript để thay input và xem từng bước. ${escape(metadata.fallback)}</p></div></note-visualization>`;
      return { raw: html, mdxExpressions: false };
    },
  };
}

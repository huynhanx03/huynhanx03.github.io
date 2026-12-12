export function stripLeadingHeading() {
  return {
    name: 'strip-leading-heading',
    before(root, context) {
      const heading = root.children.find((node) => node.type === 'heading' && node.depth === 1);
      if (heading) context.removeNode(heading);
    },
  };
}

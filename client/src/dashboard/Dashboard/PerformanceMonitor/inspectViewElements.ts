import {
  PERFORMANCE_ATTRIBUTES,
  type ViewElementCount,
} from "@common/performanceMonitor";

export const inspectViewElements = (roots: Map<string, HTMLElement>) => {
  const results: ViewElementCount[] = [];
  const deadline = performance.now() + 12;
  let total = 0;
  for (const [viewId, root] of roots) {
    if (total >= 12_000 || performance.now() >= deadline) {
      break;
    }
    const columns = new Map<string, number>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) =>
        (
          node instanceof HTMLElement &&
          node.getAttribute(PERFORMANCE_ATTRIBUTES.view)
        ) ?
          NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
    });
    let count = 0;
    let element = walker.nextNode();
    while (
      element &&
      count < 3_000 &&
      total < 12_000 &&
      performance.now() < deadline
    ) {
      count++;
      total++;
      const column =
        element instanceof Element ?
          element
            .closest(`[${PERFORMANCE_ATTRIBUTES.column}]`)
            ?.getAttribute(PERFORMANCE_ATTRIBUTES.column)
        : undefined;
      if (column) columns.set(column, (columns.get(column) ?? 0) + 1);
      element = walker.nextNode();
    }
    const [largestColumn] = [...columns].sort((a, b) => b[1] - a[1]);
    results.push({
      viewId,
      count,
      limited: !!element,
      largestColumn: largestColumn?.[0],
    });
  }
  return results;
};

import { toValueSync, Value, type Filter, type Liquid, type Template } from 'liquidjs'

/**
 * Every parsed node of one source, by its engine key. `followIncludes` goes into each included
 * macro once, so a cycle ends. Throws what the parse throws.
 */
export function walkSource(
  engine: Liquid,
  sourceKey: string,
  opts: { followIncludes: boolean },
): Template[] {
  const nodes: Template[] = []
  const entered = new Set([sourceKey])
  const visit = (templates: readonly Template[]): void => {
    for (const node of templates) {
      nodes.push(node)
      const partial = node.partialScope?.()?.name
      const enter = opts.followIncludes && partial !== undefined && !entered.has(partial)
      if (enter) entered.add(partial)
      // Asked even when not entering: a layout tag has children of its own beside its partial's.
      if (node.children) visit(toValueSync<Template[]>(node.children(enter, true)))
    }
  }
  visit(engine.parseFileSync(sourceKey))
  return nodes
}

/** The filters on a node's own arguments. */
export function filtersOf(node: Template): Filter[] {
  const filters: Filter[] = []
  for (const argument of node.arguments?.() ?? []) {
    // The others are bare tokens, which carry no filters, or empty.
    if (argument instanceof Value) filters.push(...argument.filters)
  }
  return filters
}

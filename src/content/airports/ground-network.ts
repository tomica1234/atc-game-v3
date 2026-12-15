import type { XY } from './types';

export interface GroundNode {
  id: string;
  position: XY;
}
export interface GroundEdge {
  id: string;
  from: string;
  to: string;
  path: readonly XY[];
  taxiway: string;
  oneWay?: boolean;
  /** Physical runway identifier, never the direction-dependent designator. */
  crossing?: string;
  maxSpan?: number;
}
export interface GroundNetwork {
  nodes: readonly GroundNode[];
  edges: readonly GroundEdge[];
}
export interface GroundConstraints {
  clearedCrossings?: ReadonlySet<string>;
  wingspan?: number;
}
export interface GroundRoute {
  edges: readonly string[];
  path: readonly XY[];
  distance: number;
}

const distance = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Explicit connections only: never join nearby taxiways across grass or a runway. */
export class GroundRouter {
  private readonly nodes = new Map<string, GroundNode>();
  private readonly adjacency = new Map<string, GroundEdge[]>();

  constructor(network: GroundNetwork) {
    for (const node of network.nodes) {
      if (this.nodes.has(node.id) || !node.position.every(Number.isFinite)) {
        throw new Error('Invalid ground node ' + node.id);
      }
      this.nodes.set(node.id, node);
    }
    const ids = new Set<string>();
    for (const edge of network.edges) {
      const from = this.nodes.get(edge.from);
      const to = this.nodes.get(edge.to);
      if (
        !from ||
        !to ||
        ids.has(edge.id) ||
        edge.path.length < 2 ||
        !edge.path.every((p) => p.every(Number.isFinite)) ||
        distance(from.position, edge.path[0]!) > 0.1 ||
        distance(to.position, edge.path.at(-1)!) > 0.1
      ) {
        throw new Error('Invalid ground edge ' + edge.id);
      }
      ids.add(edge.id);
      this.add(edge);
      if (!edge.oneWay) {
        this.add({ ...edge, from: edge.to, to: edge.from, path: [...edge.path].reverse() });
      }
    }
  }

  private add(edge: GroundEdge): void {
    const edges = this.adjacency.get(edge.from) ?? [];
    edges.push(edge);
    this.adjacency.set(edge.from, edges);
  }

  route(from: string, to: string, constraints: GroundConstraints = {}): GroundRoute | null {
    if (!this.nodes.has(from) || !this.nodes.has(to)) throw new Error('Unknown ground node');
    const best = new Map<string, number>([[from, 0]]);
    const previous = new Map<string, GroundEdge>();
    const open = new Set([from]);
    while (open.size) {
      const current = [...open].sort((a, b) => best.get(a)! - best.get(b)!)[0]!;
      open.delete(current);
      if (current === to) {
        const edges: GroundEdge[] = [];
        let node = to;
        while (node !== from) {
          const edge = previous.get(node)!;
          edges.unshift(edge);
          node = edge.from;
        }
        return {
          edges: edges.map((edge) => edge.id),
          path: [
            this.nodes.get(from)!.position,
            ...edges.flatMap((edge) => edge.path.slice(1)),
          ],
          distance: best.get(to)!,
        };
      }
      for (const edge of this.adjacency.get(current) ?? []) {
        if (edge.crossing && !constraints.clearedCrossings?.has(edge.crossing)) continue;
        if (edge.maxSpan !== undefined && (constraints.wingspan ?? Infinity) > edge.maxSpan) {
          continue;
        }
        const length = edge.path.slice(1).reduce((n, p, i) => n + distance(edge.path[i]!, p), 0);
        const candidate = best.get(current)! + length;
        if (candidate >= (best.get(edge.to) ?? Infinity)) continue;
        best.set(edge.to, candidate);
        previous.set(edge.to, edge);
        open.add(edge.to);
      }
    }
    return null;
  }
}

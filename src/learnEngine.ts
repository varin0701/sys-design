/**
 * Learn mode: lessons that explain a topic in full before asking anything.
 * Pure types and functions only.
 *
 * A lesson is a JSON file in learn/. It is a sequence of sections, each with
 * paragraphs and optionally a list of points, a table, a worked example and a
 * figure. Two kinds of figure exist:
 *
 *   simulation  an architecture made of the simulator's components. It is run
 *               through the real simulation, so the picture shows the actual
 *               load on every part and which parts are failing.
 *   diagram     plain boxes and arrows, for ideas the simulator can't show.
 */

import {
  TIER_ORDER,
  isConnectionAllowed,
  simulate,
  type ComponentsConfig,
  type ComponentType,
  type Graph,
  type NodeStatus,
  type SimResult,
} from './sim';

// ---------------------------------------------------------------------------
// Lesson file shape
// ---------------------------------------------------------------------------

export interface SimulationFigure {
  kind: 'simulation';
  caption: string;
  nodes: Array<{ id: string; type: ComponentType; label?: string }>;
  /** Pairs of node ids, in the direction requests travel. */
  edges: Array<[string, string]>;
  trafficRps: number;
  /** Reads per write. Defaults to 100. */
  readWriteRatio?: number;
  /** Defaults to 0.9. */
  cacheHitRate?: number;
  /** Ids of nodes shown as dead. */
  killed?: string[];
}

export interface DiagramFigure {
  kind: 'diagram';
  caption: string;
  /** Columns run left to right, starting at 0. Nodes in a column stack top to bottom. */
  nodes: Array<{ id: string; label: string; column: number; note?: string }>;
  edges: Array<{ from: string; to: string; label?: string }>;
}

export type Figure = SimulationFigure | DiagramFigure;

export interface Section {
  heading: string;
  paragraphs: string[];
  points?: string[];
  table?: { columns: string[]; rows: string[][] };
  example?: { title: string; lines: string[] };
  figure?: Figure;
}

export type Track = 'foundations' | 'patterns';

export interface Topic {
  id: string;
  track: Track;
  /** Patterns only: the heading it is listed under. */
  group?: string;
  /** Position within its track. */
  order: number;
  title: string;
  summary: string;
  /** Rough reading time. */
  minutes: number;
  /** Chapters of the notes that cover this, for further reading. */
  notesChapters: number[];
  /** Ids of practice questions where this topic matters. */
  usedIn: string[];
  sections: Section[];
  interview: {
    /** How you might put it in an interview, in the first person. */
    say: string;
    mid: string;
    senior: string;
    mistakes: string[];
  };
  recap: string[];
}

export const TRACK_NAMES: Record<Track, string> = {
  foundations: 'Foundations',
  patterns: 'Patterns',
};

// ---------------------------------------------------------------------------
// Laying out a figure
// ---------------------------------------------------------------------------

/** Diagram boxes are wider than simulation ones: their labels are free text. */
export const BOX = { width: 156, simulationWidth: 128, height: 58, margin: 12 };
/** Room between boxes. Labelled arrows need more of it than bare ones. */
const GAPS = { column: 56, simulationColumn: 40, labelledColumn: 108, row: 16, labelledRow: 34 };

export interface FigureBox {
  id: string;
  x: number;
  y: number;
  label: string;
  /** Second line: load for a simulation, the note for a diagram. */
  detail: string;
  status: NodeStatus | 'plain';
  /** 0..1, simulations only. */
  fill: number;
}

export interface FigureLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  /** Simulations: whether the connection carries traffic. Diagrams: always true. */
  active: boolean;
}

export interface FigureLayout {
  width: number;
  height: number;
  boxWidth: number;
  boxes: FigureBox[];
  lines: FigureLine[];
  /** Simulations only: the headline numbers, for the caption. */
  result: SimResult | null;
}

const whole = (n: number) => Math.round(n).toLocaleString('en-US');

function place(
  columns: string[][],
  boxWidth: number,
  columnGap: number,
  rowGap: number,
): { positions: Map<string, { x: number; y: number }>; width: number; height: number } {
  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const height = BOX.margin * 2 + tallest * BOX.height + (tallest - 1) * rowGap;
  const width = BOX.margin * 2 + columns.length * boxWidth + Math.max(0, columns.length - 1) * columnGap;
  const positions = new Map<string, { x: number; y: number }>();
  columns.forEach((ids, column) => {
    const stack = ids.length * BOX.height + (ids.length - 1) * rowGap;
    const top = (height - stack) / 2;
    ids.forEach((id, row) => {
      positions.set(id, {
        x: BOX.margin + column * (boxWidth + columnGap),
        y: top + row * (BOX.height + rowGap),
      });
    });
  });
  return { positions, width, height };
}

function connect(
  from: { x: number; y: number },
  to: { x: number; y: number },
  boxWidth: number,
): Pick<FigureLine, 'x1' | 'y1' | 'x2' | 'y2'> {
  const midY = BOX.height / 2;
  if (to.x > from.x) return { x1: from.x + boxWidth, y1: from.y + midY, x2: to.x, y2: to.y + midY };
  if (to.x < from.x) return { x1: from.x, y1: from.y + midY, x2: to.x + boxWidth, y2: to.y + midY };
  // Same column: join the facing edges.
  const midX = boxWidth / 2;
  return to.y > from.y
    ? { x1: from.x + midX, y1: from.y + BOX.height, x2: to.x + midX, y2: to.y }
    : { x1: from.x + midX, y1: from.y, x2: to.x + midX, y2: to.y + BOX.height };
}

export function simulateFigure(figure: SimulationFigure, config: ComponentsConfig): SimResult {
  const graph: Graph = {
    nodes: figure.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label })),
    edges: figure.edges.map(([source, target]) => ({ source, target })),
  };
  return simulate(
    graph,
    config,
    { scale: { readWriteRatio: figure.readWriteRatio ?? 100 } },
    { trafficRps: figure.trafficRps, cacheHitRate: figure.cacheHitRate ?? 0.9, killedNodeIds: figure.killed ?? [] },
  );
}

export function layoutFigure(figure: Figure, config: ComponentsConfig): FigureLayout {
  if (figure.kind === 'diagram') {
    const count = Math.max(0, ...figure.nodes.map((n) => n.column)) + 1;
    const columns: string[][] = Array.from({ length: count }, () => []);
    for (const node of figure.nodes) columns[node.column]?.push(node.id);
    const used = columns.filter((c) => c.length > 0);
    const columnOf = new Map(figure.nodes.map((n) => [n.id, n.column]));
    const labelled = figure.edges.filter((e) => e.label);
    const across = labelled.some((e) => columnOf.get(e.from) !== columnOf.get(e.to));
    const down = labelled.some((e) => columnOf.get(e.from) === columnOf.get(e.to));
    const { positions, width, height } = place(
      used,
      BOX.width,
      across ? GAPS.labelledColumn : GAPS.column,
      down ? GAPS.labelledRow : GAPS.row,
    );
    return {
      width,
      height,
      boxWidth: BOX.width,
      result: null,
      boxes: figure.nodes.map((n) => ({
        id: n.id,
        ...positions.get(n.id)!,
        label: n.label,
        detail: n.note ?? '',
        status: 'plain',
        fill: 0,
      })),
      lines: figure.edges
        .filter((e) => positions.has(e.from) && positions.has(e.to))
        .map((e) => ({
          ...connect(positions.get(e.from)!, positions.get(e.to)!, BOX.width),
          label: e.label ?? '',
          active: true,
        })),
    };
  }

  const result = simulateFigure(figure, config);
  const tiers = TIER_ORDER.filter((tier) => figure.nodes.some((n) => n.type === tier));
  const columns = tiers.map((tier) => figure.nodes.filter((n) => n.type === tier).map((n) => n.id));
  const { positions, width, height } = place(columns, BOX.simulationWidth, GAPS.simulationColumn, GAPS.row);
  return {
    width,
    height,
    boxWidth: BOX.simulationWidth,
    result,
    boxes: figure.nodes.map((n) => {
      const node = result.nodes[n.id];
      let detail: string;
      if (node.killed) detail = 'Down';
      else if (node.capacityRps === null) detail = `${whole(node.incomingRps)} req/s`;
      else detail = `${whole(node.incomingRps)} of ${whole(node.capacityRps)}/s`;
      return {
        id: n.id,
        ...positions.get(n.id)!,
        label: node.label,
        detail,
        status: node.status,
        fill: node.killed || node.capacityRps === null ? 0 : Math.min(1, node.utilization),
      };
    }),
    lines: figure.edges
      .filter(([from, to]) => positions.has(from) && positions.has(to))
      .map(([from, to], i) => ({
        ...connect(positions.get(from)!, positions.get(to)!, BOX.simulationWidth),
        label: '',
        active: (result.edges[i]?.rps ?? 0) > 0,
      })),
  };
}

/** One sentence of headline numbers for a simulation figure. */
export function describeResult(result: SimResult): string {
  const { totals } = result;
  if (totals.trafficRps <= 0) return 'No traffic is flowing.';
  const errors =
    totals.errorRate <= 0
      ? 'Nothing is failing'
      : `${(Math.round(totals.errorRate * 1000) / 10).toLocaleString('en-US')}% of requests fail`;
  const latency = totals.p50LatencyMs === null ? '' : `, median latency ${whole(totals.p50LatencyMs)} ms`;
  return `At ${whole(totals.trafficRps)} req/s: ${errors.toLowerCase()}${latency}.`;
}

// ---------------------------------------------------------------------------
// Quality rules
// ---------------------------------------------------------------------------

const filled = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function topicWordCount(topic: Topic): number {
  let words = 0;
  for (const section of topic.sections ?? []) {
    for (const text of [...(section.paragraphs ?? []), ...(section.points ?? []), ...(section.example?.lines ?? [])]) {
      words += wordCount(text);
    }
    for (const row of section.table?.rows ?? []) for (const cell of row) words += wordCount(cell);
  }
  return words;
}

function checkFigure(where: string, figure: Figure, config: ComponentsConfig, problems: string[]): void {
  if (!filled(figure.caption)) problems.push(`${where}: the figure needs a caption.`);
  const ids = figure.nodes.map((n) => n.id);
  if (ids.length === 0) problems.push(`${where}: the figure has no nodes.`);
  if (new Set(ids).size !== ids.length) problems.push(`${where}: two figure nodes share an id.`);

  if (figure.kind === 'diagram') {
    for (const node of figure.nodes) {
      if (!filled(node.label)) problems.push(`${where}: a diagram node has no label.`);
      else if (node.label.length > 22) problems.push(`${where}: label "${node.label}" is too long to fit its box (22 characters at most).`);
      if (node.note && node.note.length > 26) problems.push(`${where}: note "${node.note}" is too long to fit its box (26 characters at most).`);
      if (!Number.isInteger(node.column) || node.column < 0 || node.column > 4) {
        problems.push(`${where}: node "${node.id}" needs a column from 0 to 4.`);
      }
    }
    const perColumn = new Map<number, number>();
    for (const node of figure.nodes) perColumn.set(node.column, (perColumn.get(node.column) ?? 0) + 1);
    if ([...perColumn.values()].some((n) => n > 5)) problems.push(`${where}: no more than five nodes in one column.`);
    for (const edge of figure.edges) {
      if (!ids.includes(edge.from) || !ids.includes(edge.to)) problems.push(`${where}: an arrow points at a node that doesn't exist.`);
      if (edge.label && edge.label.length > 18) problems.push(`${where}: arrow label "${edge.label}" is too long (18 characters at most).`);
    }
    return;
  }
  if (figure.kind !== 'simulation') {
    problems.push(`${where}: figure kind must be "simulation" or "diagram".`);
    return;
  }

  const typeOf = new Map(figure.nodes.map((n) => [n.id, n.type]));
  for (const node of figure.nodes) {
    if (!(node.type in config.components)) problems.push(`${where}: "${node.type}" is not a simulator component.`);
  }
  for (const [from, to] of figure.edges) {
    const a = typeOf.get(from);
    const b = typeOf.get(to);
    if (!a || !b) problems.push(`${where}: a connection points at a node that doesn't exist.`);
    else if (!isConnectionAllowed(a, b)) problems.push(`${where}: requests can't travel from ${a} to ${b}.`);
  }
  for (const id of figure.killed ?? []) if (!typeOf.has(id)) problems.push(`${where}: killed node "${id}" doesn't exist.`);
  if (!(figure.trafficRps > 0)) problems.push(`${where}: trafficRps must be positive.`);
  if (problems.length === 0 || !problems.some((p) => p.startsWith(where))) {
    const result = simulateFigure(figure, config);
    const stray = result.warnings.filter((w) => w.code === 'DISCONNECTED' || w.code === 'INVALID_EDGE' || w.code === 'NO_CLIENT');
    if (stray.length > 0) problems.push(`${where}: ${stray[0].message}`);
  }
}

export interface TopicContext {
  config: ComponentsConfig;
  /** Ids of the practice questions that exist. */
  questionIds: string[];
}

/** Returns what is wrong with a lesson file, in plain words. Empty means it is good. */
export function validateTopic(topic: Topic, context: TopicContext): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(topic.id ?? '')) problems.push('id: use lower-case words joined by hyphens.');
  if (topic.track !== 'foundations' && topic.track !== 'patterns') problems.push('track: must be "foundations" or "patterns".');
  if (topic.track === 'patterns' && !filled(topic.group)) problems.push('group: a pattern needs the heading it is listed under.');
  if (!(topic.order > 0)) problems.push('order: must be a positive number.');
  if (!filled(topic.title)) problems.push('title: missing.');
  if (!filled(topic.summary)) problems.push('summary: missing.');
  if (!(topic.minutes >= 3 && topic.minutes <= 30)) problems.push('minutes: give a reading time between 3 and 30.');
  if (!Array.isArray(topic.notesChapters) || topic.notesChapters.some((n) => !(n >= 1 && n <= 28))) {
    problems.push('notesChapters: list chapter numbers from 1 to 28 (an empty list is fine).');
  }
  if (!Array.isArray(topic.usedIn)) problems.push('usedIn: list the ids of practice questions that use this (an empty list is fine).');
  else for (const id of topic.usedIn) if (!context.questionIds.includes(id)) problems.push(`usedIn: there is no practice question called "${id}".`);

  if (!Array.isArray(topic.sections) || topic.sections.length < 4) {
    problems.push('sections: a lesson needs at least four sections.');
  } else {
    const headings = topic.sections.map((s) => s.heading);
    if (new Set(headings).size !== headings.length) problems.push('sections: two sections share a heading.');
    topic.sections.forEach((section, i) => {
      const where = `sections[${i}] "${String(section.heading).slice(0, 32)}"`;
      if (!filled(section.heading)) problems.push(`sections[${i}]: missing its heading.`);
      if (!Array.isArray(section.paragraphs) || section.paragraphs.length === 0) problems.push(`${where}: needs at least one paragraph.`);
      for (const paragraph of section.paragraphs ?? []) {
        if (wordCount(paragraph) > 95) problems.push(`${where}: a paragraph runs past 95 words. Split it.`);
      }
      if (section.table) {
        const width = section.table.columns?.length ?? 0;
        if (width < 2 || width > 4) problems.push(`${where}: a table needs two to four columns.`);
        if (!section.table.rows?.length || section.table.rows.some((r) => r.length !== width)) {
          problems.push(`${where}: every table row needs one cell per column.`);
        }
      }
      if (section.example && (!filled(section.example.title) || !section.example.lines?.length)) {
        problems.push(`${where}: an example needs a title and at least one line.`);
      }
      if (section.figure) checkFigure(`${where} figure`, section.figure, context.config, problems);
    });
    if (!topic.sections.some((s) => s.figure)) problems.push('sections: include at least one figure.');
    const words = topicWordCount(topic);
    if (words < 550) problems.push(`sections: only ${words} words. A lesson should explain its topic in full (at least 550).`);
    if (words > 1700) problems.push(`sections: ${words} words is too long for one sitting (1,700 at most). Cut or split.`);
  }

  const interview = topic.interview;
  if (!interview || !filled(interview.say) || !filled(interview.mid) || !filled(interview.senior)) {
    problems.push('interview: needs "say", "mid" and "senior".');
  } else if (!Array.isArray(interview.mistakes) || interview.mistakes.length < 2) {
    problems.push('interview.mistakes: list at least two common mistakes.');
  }
  if (!Array.isArray(topic.recap) || topic.recap.length < 3 || topic.recap.length > 6) {
    problems.push('recap: give three to six points to remember.');
  }
  return problems;
}

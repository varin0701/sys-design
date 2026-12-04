import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type OnConnectEnd,
  type XYPosition,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import {
  FLOW_DESCRIPTION,
  isConnectionAllowed,
  simulate,
  type ComponentType,
  type EdgeResult,
  type Graph,
} from './sim';
import {
  EMPTY_PROGRESS,
  evaluateChecks,
  setupToApply,
  taskNowDone,
  type Check,
  type Lesson,
  type LessonProgress,
  type QuestionState,
  type StepProgress,
} from './lesson';
import type { ReferencePoint } from './practiceEngine';
import type { FailureDrill, Problem } from './types';
import { componentsConfig } from './data';
import { isRecord, load, save } from './storage';
import { SimProvider, type SimContextValue } from './SimContext';
import { ComponentNode, type ComponentNodeType } from './components/ComponentNode';
import { DesignPanel } from './components/DesignPanel';
import { FlowEdge } from './components/FlowEdge';
import { LessonPanel } from './components/LessonPanel';
import { Palette, PALETTE_DRAG_TYPE } from './components/Palette';
import { ProblemBrief } from './components/ProblemBrief';
import { SidePanel } from './components/SidePanel';

const nodeTypes = { component: ComponentNode };
const edgeTypes = { flow: FlowEdge };
const defaultEdgeOptions = {
  type: 'flow',
  markerEnd: { type: MarkerType.ArrowClosed, color: '#18233a', width: 14, height: 14 },
};
const fitViewOptions = { padding: 0.35, maxZoom: 1 };

const DEFAULT_HIT_RATE = 0.9;
const NODE_WIDTH = 184;
const NODE_HEIGHT = 96;
const DEFAULT_HINT =
  'Drag from the dot on a component\'s right edge to another component to connect them. Tap a component or connection to select it, then use its delete button.';
const NO_STEP_PROGRESS: StepProgress = {};

// ---- Building nodes and edges ---------------------------------------------

function isComponentType(value: unknown): value is ComponentType {
  return typeof value === 'string' && value in componentsConfig.components;
}

function makeNode(id: string, kind: ComponentType, label: string, position: XYPosition): ComponentNodeType {
  return { id, type: 'component', position, data: { kind, label } };
}

function makeEdge(source: string, target: string): Edge {
  return { id: `${source}->${target}`, source, target, ...defaultEdgeOptions };
}

interface CanvasState {
  nodes: ComponentNodeType[];
  edges: Edge[];
  killed: string[];
  trafficRps: number;
  cacheHitRate: number;
}

/** The naive design: the first thing most people draw, and the first thing to break. */
function starterCanvas(problem: Problem): CanvasState {
  return {
    nodes: [
      makeNode('client-1', 'client', 'Client', { x: 0, y: 120 }),
      makeNode('appServer-1', 'appServer', 'App Server', { x: 300, y: 120 }),
      makeNode('database-1', 'database', 'Database', { x: 600, y: 120 }),
    ],
    edges: [makeEdge('client-1', 'appServer-1'), makeEdge('appServer-1', 'database-1')],
    killed: [],
    trafficRps: problem.scale.designTrafficRps,
    cacheHitRate: DEFAULT_HIT_RATE,
  };
}

// ---- Remembering the canvas and lesson between visits ----------------------

function loadCanvas(problem: Problem, storageKey: string, startEmpty: boolean): CanvasState {
  const fresh = startEmpty ? { ...starterCanvas(problem), nodes: [], edges: [] } : starterCanvas(problem);
  const saved = load(storageKey);
  if (!isRecord(saved) || !Array.isArray(saved.nodes) || !Array.isArray(saved.edges)) return fresh;

  const nodes: ComponentNodeType[] = [];
  for (const n of saved.nodes) {
    if (!isRecord(n) || typeof n.id !== 'string' || !isComponentType(n.kind)) continue;
    if (typeof n.x !== 'number' || typeof n.y !== 'number' || nodes.some((other) => other.id === n.id)) continue;
    const label = typeof n.label === 'string' ? n.label : componentsConfig.components[n.kind].label;
    nodes.push(makeNode(n.id, n.kind, label, { x: n.x, y: n.y }));
  }
  const ids = new Set(nodes.map((n) => n.id));
  const edges: Edge[] = [];
  for (const e of saved.edges) {
    if (!isRecord(e) || typeof e.source !== 'string' || typeof e.target !== 'string') continue;
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    if (edges.some((other) => other.source === e.source && other.target === e.target)) continue;
    edges.push(makeEdge(e.source, e.target));
  }
  const killed = Array.isArray(saved.killed)
    ? saved.killed.filter((id): id is string => typeof id === 'string' && ids.has(id))
    : [];
  return {
    nodes,
    edges,
    killed,
    trafficRps: typeof saved.trafficRps === 'number' ? saved.trafficRps : fresh.trafficRps,
    cacheHitRate: typeof saved.cacheHitRate === 'number' ? saved.cacheHitRate : fresh.cacheHitRate,
  };
}

function saveCanvas(storageKey: string, canvas: CanvasState): void {
  save(storageKey, {
    nodes: canvas.nodes.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      x: n.position.x,
      y: n.position.y,
    })),
    edges: canvas.edges.map((e) => ({ source: e.source, target: e.target })),
    killed: canvas.killed,
    trafficRps: canvas.trafficRps,
    cacheHitRate: canvas.cacheHitRate,
  });
}

function loadProgress(lesson: Lesson | null): LessonProgress {
  if (!lesson) return EMPTY_PROGRESS;
  const saved = load(`lesson:${lesson.id}`);
  if (!isRecord(saved) || typeof saved.stepIndex !== 'number' || !isRecord(saved.steps)) return EMPTY_PROGRESS;
  return { stepIndex: saved.stepIndex, steps: saved.steps as Record<string, StepProgress> };
}

// ---- The workspace ----------------------------------------------------------

interface DrillSnapshot {
  drillId: string;
  trafficRps: number;
  cacheHitRate: number;
  killed: string[];
}

/** The design stage of a practice session. */
export interface DesignTask {
  checks: Check[];
  reference: ReferencePoint[];
  /** Whether the learner has asked for the design to be checked yet. */
  revealed: boolean;
  onChecked: (results: Array<{ label: string; passed: boolean }>) => void;
}

interface WorkspaceProps {
  problem: Problem;
  lesson: Lesson | null;
  /** Learn shows the lesson, Sandbox the palette and drills, Practice a design task. */
  mode: 'learn' | 'sandbox' | 'practice';
  briefOpen: boolean;
  onToggleBrief: () => void;
  /** Opens the notes chapter for this problem, when the notes have one. */
  onOpenNotes?: () => void;
  /** Practice only. */
  design?: DesignTask;
}

function WorkspaceInner({
  problem,
  lesson,
  mode,
  briefOpen,
  onToggleBrief,
  onOpenNotes,
  design,
}: WorkspaceProps) {
  // A practice session gets its own canvas, starting empty, so it never disturbs the lesson's.
  const storageKey = mode === 'practice' ? `canvas:practice:${problem.id}` : `canvas:${problem.id}`;
  const [initial] = useState(() => loadCanvas(problem, storageKey, mode === 'practice'));
  const [nodes, setNodes, onNodesChange] = useNodesState<ComponentNodeType>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges);
  const [killed, setKilled] = useState<string[]>(initial.killed);
  const [trafficRps, setTrafficRps] = useState(initial.trafficRps);
  const [cacheHitRate, setCacheHitRate] = useState(initial.cacheHitRate);
  const [hint, setHint] = useState<string | null>(null);
  const [drill, setDrill] = useState<DrillSnapshot | null>(null);
  const [drillMessage, setDrillMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<LessonProgress>(() => loadProgress(lesson));

  const { screenToFlowPosition, deleteElements, fitView } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);

  // ---- Simulation ---------------------------------------------------------

  const graph: Graph = useMemo(
    () => ({
      nodes: nodes.map((n) => ({ id: n.id, type: n.data.kind, label: n.data.label })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    }),
    [nodes, edges],
  );

  const result = useMemo(
    () => simulate(graph, componentsConfig, problem, { trafficRps, cacheHitRate, killedNodeIds: killed }),
    [graph, problem, trafficRps, cacheHitRate, killed],
  );

  // ---- Editing the graph --------------------------------------------------

  /** A new node of this kind, numbered after the highest one already on the canvas. */
  const newNode = useCallback(
    (kind: ComponentType, position: XYPosition): ComponentNodeType => {
      let highest = 0;
      for (const n of nodes) {
        const match = n.data.kind === kind ? /-(\d+)$/.exec(n.id) : null;
        if (match) highest = Math.max(highest, Number(match[1]));
      }
      const number = highest + 1;
      const base = componentsConfig.components[kind].label;
      return makeNode(`${kind}-${number}`, kind, number === 1 ? base : `${base} ${number}`, position);
    },
    [nodes],
  );

  /** Nudges a position down until it isn't on top of an existing node. */
  const freeSpot = useCallback(
    (position: XYPosition): XYPosition => {
      const spot = { ...position };
      const taken = () =>
        nodes.some((n) => Math.abs(n.position.x - spot.x) < 60 && Math.abs(n.position.y - spot.y) < 60);
      for (let tries = 0; tries < 40 && taken(); tries++) spot.y += NODE_HEIGHT + 28;
      return spot;
    },
    [nodes],
  );

  const addAtCenter = useCallback(
    (kind: ComponentType) => {
      const box = canvasRef.current?.getBoundingClientRect();
      const center = box
        ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
        : { x: 0, y: 0 };
      const position = freeSpot({ x: center.x - NODE_WIDTH / 2, y: center.y - NODE_HEIGHT / 2 });
      setNodes((current) => current.concat(newNode(kind, position)));
    },
    [freeSpot, newNode, screenToFlowPosition, setNodes],
  );

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const kind = event.dataTransfer.getData(PALETTE_DRAG_TYPE);
      if (!isComponentType(kind)) return;
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const position = { x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 };
      setNodes((current) => current.concat(newNode(kind, position)));
    },
    [newNode, screenToFlowPosition, setNodes],
  );

  const toggleKill = useCallback((nodeId: string) => {
    setKilled((current) =>
      current.includes(nodeId) ? current.filter((id) => id !== nodeId) : [...current, nodeId],
    );
  }, []);

  const removeNode = useCallback(
    (nodeId: string) => {
      void deleteElements({ nodes: [{ id: nodeId }] });
    },
    [deleteElements],
  );

  const duplicateNode = useCallback(
    (nodeId: string) => {
      const original = nodes.find((n) => n.id === nodeId);
      if (!original) return;
      const copy = newNode(
        original.data.kind,
        freeSpot({ x: original.position.x, y: original.position.y + NODE_HEIGHT + 28 }),
      );
      setNodes((current) => current.concat(copy));
      setEdges((current) => {
        const copies: Edge[] = [];
        for (const e of current) {
          if (e.source === nodeId) copies.push(makeEdge(copy.id, e.target));
          else if (e.target === nodeId) copies.push(makeEdge(e.source, copy.id));
        }
        return current.concat(copies);
      });
    },
    [nodes, newNode, freeSpot, setNodes, setEdges],
  );

  const simContext: SimContextValue = useMemo(
    () => ({
      result,
      edgesById: new Map<string, EdgeResult>(result.edges.map((e) => [e.id, e])),
      toggleKill,
      removeNode,
      duplicateNode,
    }),
    [result, toggleKill, removeNode, duplicateNode],
  );

  const kindOf = useCallback(
    (nodeId: string | null | undefined) => nodes.find((n) => n.id === nodeId)?.data.kind,
    [nodes],
  );

  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      const source = kindOf(connection.source);
      const target = kindOf(connection.target);
      return Boolean(source && target && isConnectionAllowed(source, target));
    },
    [kindOf],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      setHint(null);
      const { source, target } = connection;
      setEdges((current) =>
        current.some((e) => e.source === source && e.target === target)
          ? current
          : current.concat(makeEdge(source, target)),
      );
    },
    [setEdges],
  );

  // Explain a refused connection instead of silently dropping it.
  const onConnectEnd: OnConnectEnd = useCallback((_event, state) => {
    if (!state.fromNode || !state.toNode || state.isValid) return;
    const startedAtTarget = state.fromHandle?.type === 'target';
    const from = startedAtTarget ? state.toNode : state.fromNode;
    const to = startedAtTarget ? state.fromNode : state.toNode;
    const label = (data: Record<string, unknown>) => String(data.label ?? 'that component');
    setHint(
      `${label(from.data)} can't send requests to ${label(to.data)}. Requests flow ${FLOW_DESCRIPTION}.`,
    );
  }, []);

  const onNodesDelete = useCallback((deleted: ComponentNodeType[]) => {
    const gone = new Set(deleted.map((n) => n.id));
    setKilled((current) => current.filter((id) => !gone.has(id)));
  }, []);

  const clearCanvas = () => {
    setNodes([]);
    setEdges([]);
    setKilled([]);
    setDrill(null);
    setDrillMessage(null);
    setHint(null);
  };

  // ---- Failure drills (Sandbox) -------------------------------------------

  const runDrill = (next: FailureDrill) => {
    const { trafficRps: drillTraffic, cacheHitRate: drillHitRate, killType } = next.setup;
    const needs: ComponentType | undefined = killType ?? (drillHitRate !== undefined ? 'cache' : undefined);
    const victim = killType
      ? nodes.find((n) => n.data.kind === killType && !killed.includes(n.id))
      : undefined;

    if (needs && !nodes.some((n) => n.data.kind === needs && !killed.includes(n.id))) {
      const label = componentsConfig.components[needs].label;
      setDrillMessage(`This drill needs a working ${label}. Add one to the canvas and connect it first.`);
      return;
    }

    setDrillMessage(null);
    setDrill({ drillId: next.id, trafficRps, cacheHitRate, killed });
    if (drillTraffic !== undefined) setTrafficRps(drillTraffic);
    if (drillHitRate !== undefined) setCacheHitRate(drillHitRate);
    if (victim) setKilled([...killed, victim.id]);
  };

  const endDrill = useCallback(() => {
    if (!drill) return;
    setTrafficRps(drill.trafficRps);
    setCacheHitRate(drill.cacheHitRate);
    // Only keep killed what still exists.
    setKilled(drill.killed.filter((id) => nodes.some((n) => n.id === id)));
    setDrill(null);
  }, [drill, nodes]);

  // A drill left running in Sandbox would confuse the lesson, so end it.
  useEffect(() => {
    if (mode === 'learn' && drill) endDrill();
  }, [mode, drill, endDrill]);

  // ---- Lesson (Learn) -----------------------------------------------------

  const stepCount = lesson?.steps.length ?? 0;
  const stepIndex = Math.min(Math.max(0, progress.stepIndex), Math.max(0, stepCount - 1));
  const step = lesson?.steps[stepIndex] ?? null;
  const stepProgress = (step && progress.steps[step.id]) || NO_STEP_PROGRESS;

  const patchStep = useCallback((stepId: string, patch: Partial<StepProgress>) => {
    setProgress((current) => ({
      ...current,
      steps: { ...current.steps, [stepId]: { ...current.steps[stepId], ...patch } },
    }));
  }, []);

  // Each step can set its own starting point, once, the first time it is opened.
  useEffect(() => {
    if (mode !== 'learn' || !step || drill) return;
    const setup = setupToApply(step, stepProgress);
    if (!setup) return;
    if (setup.trafficRps !== undefined) setTrafficRps(setup.trafficRps);
    if (setup.cacheHitRate !== undefined) setCacheHitRate(setup.cacheHitRate);
    if (setup.reviveAll) setKilled([]);
    patchStep(step.id, { setupApplied: true });
  }, [mode, step, stepProgress, drill, patchStep]);

  const checks = useMemo(
    () => (step?.task ? evaluateChecks(step.task.checks, { result, trafficRps, cacheHitRate }) : []),
    [step, result, trafficRps, cacheHitRate],
  );

  // A task counts as done the moment every check passes, and stays done.
  useEffect(() => {
    if (mode === 'learn' && step && taskNowDone(step, stepProgress, checks)) {
      patchStep(step.id, { taskDone: true });
    }
  }, [mode, step, stepProgress, checks, patchStep]);

  // ---- Design task (Practice) ---------------------------------------------

  const designChecks = design?.checks;
  const designResults = useMemo(
    () => (designChecks ? evaluateChecks(designChecks, { result, trafficRps, cacheHitRate }) : []),
    [designChecks, result, trafficRps, cacheHitRate],
  );
  const designSignature = designResults.map((r) => (r.passed ? '1' : '0')).join('');
  const reportDesign = useRef(design?.onChecked);
  reportDesign.current = design?.onChecked;
  const designRevealed = design?.revealed ?? false;

  const recordDesign = useCallback(() => {
    reportDesign.current?.(designResults.map(({ label, passed }) => ({ label, passed })));
  }, [designResults]);

  // Once the learner has asked for a check, keep the recorded result in step with the canvas.
  useEffect(() => {
    if (designRevealed) recordDesign();
    // Only when a check flips, not on every simulation tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designRevealed, designSignature]);

  const answerQuestion = (questionIndex: number, state: QuestionState) => {
    if (!step) return;
    patchStep(step.id, { questions: { ...stepProgress.questions, [questionIndex]: state } });
  };

  const restartLesson = () => {
    const sure = window.confirm(
      'Restart the lesson? This clears your progress and puts the starting design back on the canvas.',
    );
    if (!sure) return;
    const fresh = starterCanvas(problem);
    setNodes(fresh.nodes);
    setEdges(fresh.edges);
    setKilled([]);
    setTrafficRps(fresh.trafficRps);
    setCacheHitRate(fresh.cacheHitRate);
    setDrill(null);
    setDrillMessage(null);
    setHint(null);
    setProgress(EMPTY_PROGRESS);
    window.setTimeout(() => void fitView(fitViewOptions), 60);
  };

  // ---- Saving -------------------------------------------------------------

  useEffect(() => {
    if (lesson) save(`lesson:${lesson.id}`, progress);
  }, [lesson, progress]);

  const unsaved = useRef<CanvasState | null>(null);

  useEffect(() => {
    // A drill's temporary settings are not worth remembering.
    if (drill) return;
    const canvas = { nodes, edges, killed, trafficRps, cacheHitRate };
    unsaved.current = canvas;
    const timer = window.setTimeout(() => {
      saveCanvas(storageKey, canvas);
      unsaved.current = null;
    }, 250);
    return () => window.clearTimeout(timer);
  }, [storageKey, nodes, edges, killed, trafficRps, cacheHitRate, drill]);

  // Leaving for the Library unmounts the canvas; don't lose the last quarter second of changes.
  useEffect(
    () => () => {
      if (unsaved.current) saveCanvas(storageKey, unsaved.current);
    },
    [storageKey],
  );

  // ---- Layout -------------------------------------------------------------

  return (
    <SimProvider value={simContext}>
      <div className={`workspace workspace--${mode}`}>
        {mode === 'sandbox' && <Palette layout="column" onAdd={addAtCenter} />}
        {mode === 'learn' &&
          (lesson ? (
            <LessonPanel
              lesson={lesson}
              progress={progress}
              checks={checks}
              onGoTo={(index) => setProgress((current) => ({ ...current, stepIndex: index }))}
              onPredict={(option) => step && patchStep(step.id, { prediction: option })}
              onQuestion={answerQuestion}
              onRestart={restartLesson}
            />
          ) : (
            <aside className="lesson" aria-label="Lesson">
              <div className="lesson__body">
                <p>There is no lesson for this problem yet. Add one to the lessons folder, or switch to Sandbox.</p>
              </div>
            </aside>
          ))}

        {mode === 'practice' && design && (
          <DesignPanel
            problem={problem}
            results={designResults}
            revealed={design.revealed}
            onCheck={recordDesign}
            reference={design.reference}
          />
        )}

        <div className="stage">
          {mode !== 'practice' && (
            <ProblemBrief problem={problem} open={briefOpen} onToggle={onToggleBrief} onOpenNotes={onOpenNotes} />
          )}
          {mode !== 'sandbox' && <Palette layout="strip" onAdd={addAtCenter} />}

          <div className="canvas" ref={canvasRef}>
            <div className="canvas__fill">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              defaultEdgeOptions={defaultEdgeOptions}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onConnectStart={() => setHint(null)}
              onConnectEnd={onConnectEnd}
              onNodesDelete={onNodesDelete}
              isValidConnection={isValidConnection}
              onDrop={onDrop}
              onDragOver={onDragOver}
              deleteKeyCode={['Backspace', 'Delete']}
              fitView
              fitViewOptions={fitViewOptions}
              minZoom={0.3}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#b9c2d0" />
              <Controls showInteractive={false} />
              <Panel position="top-right" className="canvas__actions">
                {killed.length > 0 && !drill && (
                  <button type="button" className="button button--quiet" onClick={() => setKilled([])}>
                    Revive all
                  </button>
                )}
                <button type="button" className="button button--quiet" onClick={clearCanvas}>
                  Clear canvas
                </button>
              </Panel>
              <Panel position="bottom-center" className={`canvas__hint${hint ? ' canvas__hint--refused' : ''}`}>
                {nodes.length === 0
                  ? 'The canvas is empty. Add a Client to start.'
                  : hint ?? DEFAULT_HINT}
              </Panel>
            </ReactFlow>
            </div>
          </div>
        </div>

        <SidePanel
          problem={problem}
          result={result}
          trafficRps={trafficRps}
          onTrafficChange={setTrafficRps}
          cacheHitRate={cacheHitRate}
          onCacheHitRateChange={setCacheHitRate}
          hasCache={nodes.some((n) => n.data.kind === 'cache')}
          showDrills={mode === 'sandbox'}
          activeDrillId={drill?.drillId ?? null}
          drillMessage={drillMessage}
          onRunDrill={runDrill}
          onEndDrill={endDrill}
        />
      </div>
    </SimProvider>
  );
}

export function Workspace(props: WorkspaceProps) {
  return (
    <ReactFlowProvider>
      {/* Remount when the problem changes so every problem starts from its own saved state. */}
      <WorkspaceInner key={`${props.mode === 'practice' ? 'practice' : 'main'}:${props.problem.id}`} {...props} />
    </ReactFlowProvider>
  );
}

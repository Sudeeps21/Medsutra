import { useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import clsx from 'clsx';
import dagre from 'dagre';
import type { FaultTree, FTNode, Gap, NodeType } from '../types';
import { playClip } from '../voice';

export interface FaultGraphProps {
  tree: FaultTree;
  gaps: Gap[];
  activeGapIndex: number;
}

interface FTFlowNodeData extends Record<string, unknown> {
  kind: 'ft';
  ftNode: FTNode;
}

interface GhostFlowNodeData extends Record<string, unknown> {
  kind: 'ghost';
  gap: Gap;
  isActive: boolean;
}

type FlowNodeData = FTFlowNodeData | GhostFlowNodeData;

const NODE_WIDTH = 240;
const NODE_HEIGHT = 112;
const GHOST_WIDTH = 190;
const GHOST_HEIGHT = 76;

const TYPE_STYLES: Record<NodeType, { bg: string; chip: string }> = {
  Symptom: {
    bg: 'bg-slate-50',
    chip: 'bg-slate-200 text-slate-900',
  },
  SafetyLockout: {
    bg: 'bg-red-50',
    chip: 'bg-red-600 text-white',
  },
  Check: {
    bg: 'bg-teal-50',
    chip: 'bg-teal-700 text-white',
  },
  Action: {
    bg: 'bg-green-50',
    chip: 'bg-green-700 text-white',
  },
  Escalate: {
    bg: 'bg-red-100',
    chip: 'bg-red-800 text-white',
  },
};

function FTNodeCard({ data }: NodeProps<Node<FTFlowNodeData>>) {
  const [expanded, setExpanded] = useState(false);
  const { ftNode } = data;
  const tint = TYPE_STYLES[ftNode.type];
  const isVerified = ftNode.status === 'verified';

  const statusRing = isVerified
    ? 'border-2 border-solid border-green-600'
    : 'border-2 border-dashed border-amber-500';

  const safetyBorder =
    ftNode.type === 'SafetyLockout' && !isVerified ? 'border-2 border-red-600' : '';

  return (
    <div
      onClick={() => setExpanded((e) => !e)}
      className={clsx(
        'rounded-xl p-3 shadow-sm cursor-pointer select-none w-[240px]',
        tint.bg,
        statusRing,
        safetyBorder
      )}
      data-testid={`graph-node-${ftNode.id}`}
    >
      <Handle type="target" position={Position.Top} className="!bg-slate-400" />
      <div className="flex items-center justify-between gap-1.5 mb-1.5">
        <span className={clsx('px-2 py-0.5 rounded-md text-[16px] font-bold', tint.chip)}>
          {ftNode.type}
        </span>
        <div className="flex items-center gap-1">
          {ftNode.audio_clip_id && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void playClip(ftNode.audio_clip_id!);
              }}
              className="px-2 py-0.5 rounded-full bg-white border border-slate-300 text-[16px] font-semibold text-slate-800 hover:bg-slate-100"
              title="Play engineer's 4s clip"
            >
              🔊 4s
            </button>
          )}
          {isVerified && (
            <span title="Verified & locked" aria-label="Verified" className="text-[16px]">
              🔒
            </span>
          )}
        </div>
      </div>

      <p
        className={clsx(
          'text-[16px] leading-snug text-slate-900 font-medium',
          !expanded && 'line-clamp-2'
        )}
      >
        {ftNode.canonical_prompt}
      </p>

      {ftNode.suspected_part && (
        <p className="mt-1 text-[16px] font-semibold text-red-900">
          Part: {ftNode.suspected_part}
        </p>
      )}
      <Handle type="source" position={Position.Bottom} className="!bg-slate-400" />
    </div>
  );
}

function GhostNodeCard({ data }: NodeProps<Node<GhostFlowNodeData>>) {
  const { gap, isActive } = data;
  return (
    <div
      className={clsx(
        'rounded-xl border-2 border-dashed border-red-600 bg-red-50/90 p-2.5 w-[190px] text-center',
        isActive && 'animate-pulse shadow-[0_0_16px_rgba(220,38,38,0.65)] ring-2 ring-red-400'
      )}
      data-testid="graph-ghost-node"
      data-active={isActive ? 'true' : 'false'}
      data-gap-kind={gap.kind}
    >
      <Handle type="target" position={Position.Top} className="!bg-red-500" />
      <div className="text-xl font-extrabold text-red-700 leading-none">?</div>
      <div className="text-[16px] font-semibold text-red-900 mt-1">
        {gap.kind.replace(/_/g, ' ')}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-red-500" />
    </div>
  );
}

const nodeTypes = {
  ftNode: FTNodeCard,
  ghostNode: GhostNodeCard,
};

function buildGraphElements(
  tree: FaultTree,
  gaps: Gap[],
  activeGapIndex: number
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const rawNodes: Node<FlowNodeData>[] = tree.nodes.map((n) => ({
    id: n.id,
    type: 'ftNode',
    position: { x: 0, y: 0 },
    data: { kind: 'ft', ftNode: n },
  }));

  const nodeMap = new Map(tree.nodes.map((n) => [n.id, n]));
  const rawEdges: Edge[] = [];

  for (const n of tree.nodes) {
    if (n.type === 'Check') {
      if (n.yes_next && nodeMap.has(n.yes_next)) {
        rawEdges.push({
          id: `e-${n.id}-yes-${n.yes_next}`,
          source: n.id,
          target: n.yes_next,
          label: 'YES',
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { stroke: '#0d9488', strokeWidth: 2 },
        });
      }
      if (n.no_next && nodeMap.has(n.no_next)) {
        rawEdges.push({
          id: `e-${n.id}-no-${n.no_next}`,
          source: n.id,
          target: n.no_next,
          label: 'NO',
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { stroke: '#334155', strokeWidth: 2 },
        });
      }
    } else if (n.next && nodeMap.has(n.next)) {
      rawEdges.push({
        id: `e-${n.id}-next-${n.next}`,
        source: n.id,
        target: n.next,
        markerEnd: { type: MarkerType.ArrowClosed },
        style: { stroke: '#475569', strokeWidth: 2 },
      });
    }
  }

  // Insert ghost nodes for missing branches and missing safety lockout
  gaps.forEach((gap, idx) => {
    const isActive = idx === activeGapIndex;
    if (gap.kind === 'MISSING_SAFETY_LOCKOUT' && gap.node_id) {
      const ghostId = `ghost-safety-${idx}`;
      rawNodes.push({
        id: ghostId,
        type: 'ghostNode',
        position: { x: 0, y: 0 },
        data: { kind: 'ghost', gap, isActive },
      });

      // Place ghost between parent (e.g. Symptom) and gap.node_id
      const incomingIdx = rawEdges.findIndex((e) => e.target === gap.node_id);
      if (incomingIdx >= 0) {
        const incoming = rawEdges[incomingIdx];
        rawEdges.splice(incomingIdx, 1);
        rawEdges.push({
          id: `e-${incoming.source}-${ghostId}`,
          source: incoming.source,
          target: ghostId,
          label: incoming.label,
          animated: true,
          style: { stroke: '#dc2626', strokeDasharray: '5 5', strokeWidth: 2 },
        });
      }
      rawEdges.push({
        id: `e-${ghostId}-${gap.node_id}`,
        source: ghostId,
        target: gap.node_id,
        animated: true,
        style: { stroke: '#dc2626', strokeDasharray: '5 5', strokeWidth: 2 },
      });
    } else if (
      (gap.kind === 'MISSING_YES_BRANCH' || gap.kind === 'MISSING_NO_BRANCH') &&
      gap.node_id
    ) {
      const ghostId = `ghost-branch-${idx}`;
      rawNodes.push({
        id: ghostId,
        type: 'ghostNode',
        position: { x: 0, y: 0 },
        data: { kind: 'ghost', gap, isActive },
      });
      rawEdges.push({
        id: `e-${gap.node_id}-${ghostId}`,
        source: gap.node_id,
        target: ghostId,
        label: gap.kind === 'MISSING_YES_BRANCH' ? 'YES ?' : 'NO ?',
        animated: true,
        style: { stroke: '#dc2626', strokeDasharray: '5 5', strokeWidth: 2 },
      });
    }
  });

  // Dagre top-to-bottom layout
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 40, ranksep: 60 });

  for (const node of rawNodes) {
    const isGhost = node.type === 'ghostNode';
    g.setNode(node.id, {
      width: isGhost ? GHOST_WIDTH : NODE_WIDTH,
      height: isGhost ? GHOST_HEIGHT : NODE_HEIGHT,
    });
  }
  for (const edge of rawEdges) {
    g.setEdge(edge.source, edge.target);
  }
  dagre.layout(g);

  const layoutedNodes = rawNodes.map((node) => {
    const pos = g.node(node.id);
    const isGhost = node.type === 'ghostNode';
    const w = isGhost ? GHOST_WIDTH : NODE_WIDTH;
    const h = isGhost ? GHOST_HEIGHT : NODE_HEIGHT;
    return {
      ...node,
      position: {
        x: pos.x - w / 2,
        y: pos.y - h / 2,
      },
    };
  });

  return { nodes: layoutedNodes, edges: rawEdges };
}

export function FaultGraph({ tree, gaps, activeGapIndex }: FaultGraphProps) {
  const { nodes, edges } = useMemo(
    () => buildGraphElements(tree, gaps, activeGapIndex),
    [tree, gaps, activeGapIndex]
  );

  const layoutKey = `${tree.id}-${tree.nodes.length}-${gaps.length}-${activeGapIndex}-${tree.status}`;

  return (
    <div className="space-y-2" data-testid="fault-graph">
      <div className="h-[360px] w-full rounded-2xl border border-slate-300 bg-white overflow-hidden">
        <ReactFlow
          key={layoutKey}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={true}
          zoomOnPinch={true}
          panOnDrag={true}
          minZoom={0.3}
          maxZoom={1.8}
        >
          <Background gap={16} color="#e2e8f0" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[16px] px-1 text-slate-700">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border-2 border-dashed border-amber-500 inline-block" />
          Draft
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border-2 border-red-600 border-dashed bg-red-50 inline-block" />
          Gap (?)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded border-2 border-green-600 bg-green-50 inline-block" />
          Verified 🔒
        </span>
      </div>
    </div>
  );
}

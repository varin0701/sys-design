import { createContext, useContext } from 'react';
import type { EdgeResult, SimResult } from './sim';

/**
 * Canvas nodes and edges read the latest simulation result from here, so the
 * result never has to be copied into React Flow's own node data.
 */
export interface SimContextValue {
  result: SimResult;
  edgesById: Map<string, EdgeResult>;
  toggleKill: (nodeId: string) => void;
  removeNode: (nodeId: string) => void;
  /** Adds a copy of the node with the same connections. */
  duplicateNode: (nodeId: string) => void;
}

const SimContext = createContext<SimContextValue | null>(null);

export const SimProvider = SimContext.Provider;

export function useSim(): SimContextValue {
  const value = useContext(SimContext);
  if (!value) throw new Error('useSim must be used inside a SimProvider');
  return value;
}

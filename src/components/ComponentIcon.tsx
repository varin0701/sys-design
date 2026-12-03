import type { ReactNode } from 'react';
import type { ComponentType } from '../sim';

const shapes: Record<ComponentType, ReactNode> = {
  client: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  cdn: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  loadBalancer: <path d="M3 12h7M10 12l5-6h6M10 12h11M10 12l5 6h6" />,
  appServer: (
    <>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M7.5 7.5h.01M7.5 16.5h.01" />
    </>
  ),
  cache: <path d="M13 3 5 13h6l-1 8 8-10h-6z" />,
  queue: (
    <>
      <rect x="3" y="8" width="4.5" height="8" rx="1" />
      <rect x="9.75" y="8" width="4.5" height="8" rx="1" />
      <rect x="16.5" y="8" width="4.5" height="8" rx="1" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
    </>
  ),
  readReplica: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" strokeDasharray="3 2.2" />
    </>
  ),
};

export function ComponentIcon({ kind }: { kind: ComponentType }) {
  return (
    <svg
      className="component-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {shapes[kind]}
    </svg>
  );
}

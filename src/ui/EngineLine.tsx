import type { EngineStatus } from '@/shared/messages';

/** The on-device model's state: loading progress, ready (and on which backend), or why it failed. */
export function EngineLine({ status, onRetry }: { status: EngineStatus; onRetry(): void }) {
  if (status.state === 'ready') {
    return (
      <div className="flex items-center gap-2 px-0.5 text-[11px] text-muted" title={status.detail}>
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
        On-device model ready · {status.device === 'webgpu' ? 'WebGPU' : 'WebAssembly'}
        {status.detail && <span className="truncate">· {status.detail}</span>}
      </div>
    );
  }
  if (status.state === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
        <span className="min-w-0 flex-1 truncate" title={status.detail}>
          Model failed to load: {status.detail}
        </span>
        <button type="button" className="cursor-pointer font-medium underline" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  const percent = Math.round(status.progress * 100);
  return (
    <div className="px-0.5" role="status">
      <div className="mb-1 flex justify-between text-[11px] text-muted">
        <span>Loading on-device model…</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-inset" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, percent)}%` }} />
      </div>
    </div>
  );
}

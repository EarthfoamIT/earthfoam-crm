import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui';

interface BccBatchPanelProps {
  emails: string[];
  batchSize?: number;
  onCopied?: (batchIndex: number, count: number) => void;
}

export const BccBatchPanel: React.FC<BccBatchPanelProps> = ({
  emails,
  batchSize = 50,
  onCopied,
}) => {
  const [copiedBatches, setCopiedBatches] = useState<Record<number, boolean>>({});

  const batches = useMemo(() => {
    const clean = emails.map((e) => String(e || '').trim()).filter(Boolean);
    const out: string[][] = [];
    for (let i = 0; i < clean.length; i += batchSize) {
      out.push(clean.slice(i, i + batchSize));
    }
    return out;
  }, [emails, batchSize]);

  if (batches.length === 0) {
    return (
      <div className="text-xs text-muted">
        No eligible recipients selected yet.
      </div>
    );
  }

  const copyBatch = async (idx: number, list: string[]) => {
    await navigator.clipboard.writeText(list.join(', '));
    setCopiedBatches((prev) => ({ ...prev, [idx]: true }));
    onCopied?.(idx, list.length);
  };

  if (batches.length === 1) {
    return (
      <Button
        variant="outlined"
        size="sm"
        onClick={() => void copyBatch(0, batches[0])}
      >
        {copiedBatches[0] ? (
          <Check className="w-3.5 h-3.5 text-[#067647]" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
        {copiedBatches[0]
          ? `Copied BCC (${batches[0].length})`
          : `Copy BCC (${batches[0].length})`}
      </Button>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-muted">
        Split into {batches.length} batches of up to {batchSize} to avoid mail-provider throttling:
      </div>
      <div className="flex flex-wrap gap-1.5">
        {batches.map((batch, idx) => {
          const done = Boolean(copiedBatches[idx]);
          return (
            <Button
              key={`bcc-batch-${idx}`}
              variant={done ? 'tonal' : 'outlined'}
              size="sm"
              onClick={() => void copyBatch(idx, batch)}
            >
              {done ? (
                <Check className="w-3.5 h-3.5 text-[#067647]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              Batch {idx + 1} of {batches.length} ({batch.length})
            </Button>
          );
        })}
      </div>
    </div>
  );
};

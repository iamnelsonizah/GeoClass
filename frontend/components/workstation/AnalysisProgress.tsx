'use client';

import React, { useEffect, useState } from 'react';

export type StageState = 'waiting' | 'running' | 'done' | 'failed';
export interface AnalysisStages { imagery: StageState; classify: StageState }

const STATE_LABEL: Record<StageState, string> = { waiting: 'Waiting', running: 'Working', done: 'Done', failed: 'Failed' };

/** What the analysis is doing right now, one line per stage. */
export default function AnalysisProgress({ stages, sensorLabel, areaHa }: { stages: AnalysisStages; sensorLabel: string; areaHa: number | null }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  const rows: { key: keyof AnalysisStages; title: string; detail: string }[] = [
    {
      key: 'imagery',
      title: 'Building a cloud-free image',
      detail: `Every ${sensorLabel} scene for your dates, with clouds and shadows removed.`,
    },
    {
      key: 'classify',
      title: 'Classifying land cover',
      detail: 'Learning from sample points in your area, then labelling every pixel and measuring each class.',
    },
  ];

  return (
    <div role="status" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="panel-title">Analysing{areaHa ? ` ${Math.round(areaHa).toLocaleString()} ha` : ''}</h3>
        <span className="text-[12px] tabular-nums text-[#5E6963]" aria-hidden="true">{elapsed} s</span>
      </div>
      <ol className="stage-list">
        {rows.map((r) => (
          <li key={r.key} data-state={stages[r.key]}>
            <div className="flex items-baseline justify-between gap-3">
              <b>{r.title}</b>
              <span>{STATE_LABEL[stages[r.key]]}</span>
            </div>
            <p>{r.detail}</p>
            <div className="stage-bar"><i /></div>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[12px] leading-relaxed text-[#5E6963]">
        {elapsed > 60
          ? 'Still working. Large areas and long date ranges take longer.'
          : 'This usually takes 20 to 40 seconds. You can keep moving the map while it runs.'}
      </p>
    </div>
  );
}

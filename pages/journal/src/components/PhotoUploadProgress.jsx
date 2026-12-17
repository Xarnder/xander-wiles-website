import { useEffect, useState } from 'react';
import { Clock, CloudUpload } from 'lucide-react';
import { uploadEstimate } from '../utils/uploadTiming';

export default function PhotoUploadProgress({ progress }) {
    const { stage, index, total, startedAt = 0, photoMs } = progress;
    const saving = index === total;
    const [now, setNow] = useState(0);

    useEffect(() => {
        if (!photoMs || saving) return;
        const timer = setInterval(() => setNow(performance.now()), 250);
        return () => clearInterval(timer);
    }, [photoMs, saving]);

    const { fraction, eta } = uploadEstimate(progress, Math.max(0, now - startedAt));
    const label = saving ? 'Saving photos…' : `${stage} photo ${index + 1} of ${total}`;
    const indeterminate = !photoMs && !saving && index === 0;

    return (
        <div className="photo-upload @container mb-3 rounded-2xl border border-blue-500/20 bg-blue-500/5 px-3.5 py-3">
            <div className="mb-2.5 flex flex-col items-start gap-1 tabular-nums @min-[320px]:flex-row @min-[320px]:items-center @min-[320px]:justify-between">
                <span role="status" className="flex items-center gap-2 text-sm font-medium">
                    <CloudUpload aria-hidden="true" className="size-5 shrink-0 text-blue-500" />
                    {label}
                </span>
                {eta && (
                    <span className="flex items-center gap-1.5 text-xs text-text-secondary">
                        <Clock aria-hidden="true" className="size-3.5" />
                        {eta}
                    </span>
                )}
            </div>
            <div
                role="progressbar"
                aria-label="Photo upload"
                aria-valuenow={indeterminate ? undefined : Math.round(fraction * 100)}
                aria-valuetext={label}
                className="h-2.5 overflow-hidden rounded-full bg-blue-500/15"
            >
                <div
                    key={indeterminate ? 'waiting' : 'progress'}
                    className={`photo-upload-fill ${indeterminate ? 'is-estimating' : ''}`}
                    style={{ width: indeterminate ? '35%' : `${fraction * 100}%` }}
                />
            </div>
        </div>
    );
}

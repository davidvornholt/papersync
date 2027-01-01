'use client';

import { Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Spinner } from '@/shared/components/motion-loading';
import type { SaveStatus } from '@/shared/hooks/use-settings-autosave';
import { presence, textSwap } from '@/shared/motion/presets';

type SettingsSaveStatusProps = {
  readonly status: SaveStatus;
  readonly onRetry: () => void;
};

/** Sticky autosave indicator: changes persist as they happen. */
export const SettingsSaveStatus = ({
  status,
  onRetry,
}: SettingsSaveStatusProps): React.ReactElement => {
  // Next.js keeps a left screen hidden, where exit animations never finish and
  // would hold back a status that changed meanwhile. Showing the screen again
  // runs this effect, which starts the indicator afresh.
  const [shownCount, setShownCount] = useState(0);
  useEffect(() => {
    setShownCount((count) => count + 1);
  }, []);
  return (
    <div
      role="status"
      aria-label="Save status"
      aria-live="polite"
      className="border-hairline bg-paper/90 sticky bottom-0 z-10 mt-10 flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t py-2 backdrop-blur-sm"
    >
      <p className="text-graphite text-[13px]">
        Subjects and timetable sync across your browsers. AI settings stay in
        this browser.
      </p>
      <div className="mono flex min-w-32 shrink-0 items-center justify-end gap-2 text-[11px] tracking-[0.18em] uppercase">
        <AnimatePresence key={shownCount} mode="wait" initial={false}>
          {status.kind === 'saving' ? (
            <motion.span
              key="saving"
              variants={textSwap}
              {...presence}
              className="text-graphite flex items-center gap-2"
            >
              <Spinner size="sm" />
              Saving
            </motion.span>
          ) : null}
          {status.kind === 'saved' ? (
            <motion.span
              key="saved"
              variants={textSwap}
              {...presence}
              className="text-positive flex items-center gap-2"
            >
              <Check size={14} aria-hidden={true} />
              Saved
            </motion.span>
          ) : null}
          {status.kind === 'error' ? (
            <motion.span
              key="error"
              variants={textSwap}
              {...presence}
              className="text-accent flex items-center gap-3 tracking-normal normal-case"
            >
              <span className="text-[13px]">{status.message}</span>
              <button
                type="button"
                onClick={onRetry}
                className="mono text-ink min-h-10 cursor-pointer text-[11px] tracking-[0.18em] uppercase underline underline-offset-4"
              >
                Retry
              </button>
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
};

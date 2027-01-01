'use client';

import { Plus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { chip, open, presence } from '@/shared/motion/presets';
import type { Subject } from '@/shared/settings/schema';

type SubjectPickerProps = {
  /** Where the picked subjects apply, for example "Monday"; used in labels. */
  readonly scope: string;
  readonly subjects: ReadonlyArray<Subject>;
  readonly selectedIds: ReadonlyArray<string>;
  readonly onAdd: (subjectId: string) => void;
  readonly onRemove: (subjectId: string) => void;
  readonly emptyLabel: string;
};

/**
 * Picks the distinct subjects for one day. Chosen subjects sit in sheet
 * order with a remove control; the remaining subjects wait below as chips.
 */
export const SubjectPicker = ({
  scope,
  subjects,
  selectedIds,
  onAdd,
  onRemove,
  emptyLabel,
}: SubjectPickerProps): React.ReactElement => {
  const byId = new Map(subjects.map((subject) => [subject.id, subject]));
  const chosen = selectedIds.flatMap((id) => {
    const subject = byId.get(id);
    return subject ? [subject] : [];
  });
  const available = subjects.filter(
    (subject) => !selectedIds.includes(subject.id),
  );

  return (
    <div className="space-y-4">
      <ol
        aria-label={`Subjects on ${scope}`}
        className="flex min-h-11 flex-wrap items-center gap-2"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {chosen.length === 0 ? (
            <motion.li
              key="empty"
              layout={true}
              variants={chip}
              {...presence}
              className="serif-italic text-graphite list-none text-[14px]"
            >
              {emptyLabel}
            </motion.li>
          ) : (
            chosen.map((subject, index) => (
              <motion.li
                key={subject.id}
                layout={true}
                layoutId={`subject-chip-${scope}-${subject.id}`}
                variants={chip}
                {...presence}
                transition={open}
                className="bg-ink text-paper flex items-center gap-1 pr-1 pl-3"
              >
                <span className="mono text-paper/60 text-[10px]">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="py-2 text-[13px]">{subject.name}</span>
                <button
                  type="button"
                  onClick={() => onRemove(subject.id)}
                  aria-label={`Remove ${subject.name} from ${scope}`}
                  className="text-paper/70 hover:text-paper focus-visible:text-paper inline-flex size-8 cursor-pointer touch-manipulation items-center justify-center transition-colors"
                >
                  <X size={14} aria-hidden={true} />
                </button>
              </motion.li>
            ))
          )}
        </AnimatePresence>
      </ol>

      {available.length > 0 ? (
        <ul
          aria-label={`Subjects not on ${scope}`}
          className="flex flex-wrap gap-2"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {available.map((subject) => (
              <motion.li
                key={subject.id}
                layout={true}
                layoutId={`subject-chip-${scope}-${subject.id}`}
                variants={chip}
                {...presence}
                transition={open}
              >
                <button
                  type="button"
                  onClick={() => onAdd(subject.id)}
                  aria-label={`Add ${subject.name} to ${scope}`}
                  className="border-hairline-strong bg-paper text-ink hover:border-ink hover:bg-paper-deep focus-visible:border-ink inline-flex min-h-10 cursor-pointer touch-manipulation items-center gap-1.5 border px-3 text-[13px] transition-colors"
                >
                  <Plus
                    size={13}
                    aria-hidden={true}
                    className="text-graphite"
                  />
                  {subject.name}
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : null}
    </div>
  );
};

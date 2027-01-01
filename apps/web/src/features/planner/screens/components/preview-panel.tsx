'use client';

import { Button } from '@papersync/ui/button';
import { Card, CardContent, CardHeader } from '@papersync/ui/card';
import { AnimatePresence } from 'motion/react';
import { StateView } from '@/shared/components/motion-layout';
import { Spinner } from '@/shared/components/motion-loading';
import { SuccessCheck } from '@/shared/components/success-check';
import type { PreviewPanelState } from '../planner-screen-types';

type PreviewPanelProps = {
  readonly state: PreviewPanelState;
  readonly onDownload: () => void;
  readonly onOpen: () => void;
  readonly weekId: string;
  readonly errorMessage?: string;
};

export const PreviewPanel = ({
  state,
  onDownload,
  onOpen,
  weekId,
  errorMessage,
}: PreviewPanelProps): React.ReactElement => (
  <Card className="h-full">
    <CardHeader>
      <h2 className="serif text-ink text-[20px] tracking-[-0.022em]">
        Preview
      </h2>
    </CardHeader>
    <CardContent className="flex min-h-[320px] items-center justify-center sm:min-h-[400px]">
      <AnimatePresence mode="wait">
        {state === 'generating' ? <PreviewGeneratingState /> : null}
        {state === 'generated' ? (
          <PreviewGeneratedState
            weekId={weekId}
            onDownload={onDownload}
            onOpen={onOpen}
          />
        ) : null}
        {state === 'configure' ? <PreviewConfigureState /> : null}
        {state === 'error' ? (
          <PreviewErrorState
            errorMessage={errorMessage ?? 'An unexpected error occurred'}
          />
        ) : null}
      </AnimatePresence>
    </CardContent>
  </Card>
);

const PreviewGeneratingState = (): React.ReactElement => (
  <StateView key="generating" className="space-y-4 text-center">
    <div className="mx-auto flex size-16 items-center justify-center">
      <Spinner size="lg" />
    </div>
    <div>
      <p className="serif text-ink text-[18px]">Generating PDF…</p>
      <p className="text-graphite mt-1 text-[13px]">
        Setting your weekly planner
      </p>
    </div>
  </StateView>
);

type PreviewGeneratedStateProps = {
  readonly weekId: string;
  readonly onDownload: () => void;
  readonly onOpen: () => void;
};

const PreviewGeneratedState = ({
  weekId,
  onDownload,
  onOpen,
}: PreviewGeneratedStateProps): React.ReactElement => (
  <StateView
    key="generated"
    className="mx-auto w-full max-w-xs space-y-6 text-center"
  >
    <SuccessCheck className="mx-auto size-16" title="Success" />
    <div>
      <p className="serif text-ink text-[22px] tracking-[-0.022em]">
        PDF generated
      </p>
      <p className="text-graphite mt-1 text-[13px]">
        Your planner for <span className="mono text-[12px]">{weekId}</span> is
        ready
      </p>
    </div>
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:gap-3">
      <Button
        onClick={onOpen}
        variant="secondary"
        size="lg"
        className="sm:flex-1"
      >
        Open
      </Button>
      <Button onClick={onDownload} size="lg" className="sm:flex-1">
        Download
      </Button>
    </div>
  </StateView>
);

const PreviewConfigureState = (): React.ReactElement => (
  <StateView key="configure" className="text-center">
    <div className="border-hairline-strong hover:border-accent/60 mx-auto mb-4 flex h-56 w-40 items-center justify-center border border-dashed transition-colors sm:h-64 sm:w-48">
      <svg
        className="text-graphite size-10 sm:size-12"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <title>Document preview</title>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.4}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    </div>
    <p className="text-graphite text-[13px]">
      Review the schedule, then generate your PDF
    </p>
  </StateView>
);

const PreviewErrorState = ({
  errorMessage,
}: {
  readonly errorMessage: string;
}): React.ReactElement => (
  <StateView key="error" className="mx-auto max-w-xs space-y-4 text-center">
    <div className="bg-accent-soft/60 mx-auto flex size-14 items-center justify-center rounded-full">
      <svg
        className="text-accent size-7"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        <title>Error</title>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.6}
          d="M6 18L18 6M6 6l12 12"
        />
      </svg>
    </div>
    <div>
      <p className="serif text-ink text-[18px]">Generation failed</p>
      <p className="text-graphite mt-1 text-[13px]">{errorMessage}</p>
    </div>
  </StateView>
);

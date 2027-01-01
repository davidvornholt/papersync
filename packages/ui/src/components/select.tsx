import type { ComponentProps } from 'react';

export const Select = ({
  className = '',
  ...props
}: ComponentProps<'select'>) => (
  <select
    {...props}
    className={`paper-select border-graphite bg-paper text-ink focus-visible:outline-accent min-h-11 cursor-pointer appearance-none rounded-none border py-2.5 pr-10 pl-3 focus-visible:outline-2 focus-visible:outline-offset-3 disabled:cursor-not-allowed disabled:opacity-50 forced-colors:appearance-auto ${className}`}
  />
);

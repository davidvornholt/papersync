import type { DiscoveredScanner } from '@/features/scanner/services/scanner-discovery-types';

type NetworkScannerListProps = {
  readonly scanners: ReadonlyArray<DiscoveredScanner>;
  readonly selectedScannerId?: string;
  readonly onSelect: (scanner: DiscoveredScanner) => void;
};

export const NetworkScannerList = ({
  scanners,
  selectedScannerId,
  onSelect,
}: NetworkScannerListProps): React.ReactElement => (
  <div className="-mx-1">
    {scanners.map((scanner) => {
      const isSelected = selectedScannerId === scanner.id;
      return (
        <button
          key={scanner.id}
          type="button"
          onClick={() => onSelect(scanner)}
          className={`border-hairline relative w-full cursor-pointer touch-manipulation border-b px-4 py-3 text-left transition-colors duration-200 last:border-b-0 ${
            isSelected
              ? 'bg-paper-deep'
              : 'hover:bg-paper-deep/50 focus-visible:bg-paper-deep/50 bg-transparent'
          }`}
        >
          {isSelected ? (
            <span
              aria-hidden={true}
              className="bg-accent absolute inset-y-0 left-0 w-[2px]"
            />
          ) : null}
          <p className="serif text-ink text-[16px] leading-tight">
            {scanner.name}
          </p>
          <p className="mono text-graphite mt-1 text-[11px]">
            {scanner.host}:{scanner.port}
          </p>
        </button>
      );
    })}
  </div>
);

import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import StandardButton from '../../ui/StandardButton';
import { useThemeColor } from '../../../hooks/useThemeColor';

export interface ManageCardsOption {
  key: string;
  label: string;
  group: string;
}

interface ManageCardsMenuProps {
  options: ManageCardsOption[];
  hidden: ReadonlySet<string>;
  ready: boolean;
  loaded: boolean;
  onToggle: (key: string) => void;
  onShowAll: () => void;
  onReload: () => Promise<boolean>;
  onReloadFailed: () => void;
}

const ManageCardsMenu = ({
  options,
  hidden,
  ready,
  loaded,
  onToggle,
  onShowAll,
  onReload,
  onReloadFailed,
}: ManageCardsMenuProps) => {
  const { themeColor, fullColor } = useThemeColor();
  const [open, setOpen] = useState(false);
  const [reloading, setReloading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleButtonClick = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (loaded) {
      setOpen(true);
      return;
    }
    setReloading(true);
    const ok = await onReload();
    setReloading(false);
    if (ok) setOpen(true);
    else onReloadFailed();
  };

  const groups: Array<{ name: string; items: ManageCardsOption[] }> = [];
  options.forEach(option => {
    const group = groups.find(entry => entry.name === option.group);
    if (group) group.items.push(option);
    else groups.push({ name: option.group, items: [option] });
  });
  const hiddenCount = options.filter(option => hidden.has(option.key)).length;

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <StandardButton
        variant="secondary"
        size="sm"
        icon={SlidersHorizontal}
        onClick={() => void handleButtonClick()}
        disabled={!ready}
        loading={reloading}
      >
        Manage Cards
      </StandardButton>
      {open && (
        <div
          role="group"
          aria-label="Cards to show"
          className="absolute right-0 mt-1 w-64 max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-lg border border-gray-200 z-50 p-3 max-h-[70vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-gray-700">Show these cards</span>
            <span className="text-[10px] text-gray-400">
              {options.length - hiddenCount} of {options.length}
            </span>
          </div>
          {groups.map(group => (
            <div key={group.name} className="mb-2">
              {groups.length > 1 && (
                <div className="text-[10px] font-medium text-gray-500 uppercase tracking-wide mb-1">{group.name}</div>
              )}
              {group.items.map(option => (
                <label
                  key={option.key}
                  className="flex items-center gap-2 p-1 rounded text-sm cursor-pointer hover:bg-gray-100"
                >
                  <input
                    type="checkbox"
                    checked={!hidden.has(option.key)}
                    onChange={() => onToggle(option.key)}
                    className={`rounded border-gray-300 text-${fullColor} focus:ring-${themeColor}-600 w-3.5 h-3.5 shrink-0`}
                  />
                  <span className="text-gray-700 truncate">{option.label}</span>
                </label>
              ))}
            </div>
          ))}
          <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onShowAll}
              disabled={hiddenCount === 0}
              className={`text-xs text-${themeColor}-600 hover:text-${themeColor}-800 disabled:text-gray-400 disabled:cursor-not-allowed`}
            >
              Show all
            </button>
            <span className="text-[10px] text-gray-400">Only changes your view</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManageCardsMenu;

import { useId, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import { SPRING_UI } from '../lib/motion';

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
}

interface MonochromeTabsProps<T extends string> {
  options: readonly SegmentedTabOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  'aria-label': string;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Monochrome obsidian liquid-glass segmented control whose active indicator
 * glides with the shared SPRING_UI physics token (transform-only layoutId).
 */
export function MonochromeTabs<T extends string>({
  options,
  value,
  onValueChange,
  'aria-label': ariaLabel,
  className = '',
  size = 'sm',
}: MonochromeTabsProps<T>) {
  const groupId = useId();

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx === -1) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      onValueChange(options[(idx + 1) % options.length].value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      onValueChange(options[(idx - 1 + options.length) % options.length].value);
    }
  };

  const pad = size === 'md' ? 'h-9 px-4 text-xs' : 'h-8 px-3 text-xs';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={`inline-flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.04] p-1 ${className}`}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(opt.value)}
            className={`relative inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap select-none transition-colors duration-[180ms] ${pad} ${
              selected ? 'text-white' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            {selected && (
              <motion.span
                layoutId={`mono-tab-pill-${groupId}`}
                transition={SPRING_UI}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full border border-white/22 bg-white/[0.15] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

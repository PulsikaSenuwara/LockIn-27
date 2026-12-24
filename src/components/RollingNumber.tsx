import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SPRING_UI } from '../lib/motion';

interface RollingNumberProps {
  value: string | number;
  className?: string;
  ariaLabel?: string;
}

/**
 * Tide-style rolling vertical odometer numerals with strict tabular-nums alignment.
 * Only animates digits when the stringified value actually changes (no re-rolling on
 * tab switches or unrelated parent re-renders). Pure transform + opacity (60fps).
 */
export function RollingNumber({ value, className = '', ariaLabel }: RollingNumberProps) {
  const str = String(value);
  const prevStrRef = useRef(str);
  const changed = prevStrRef.current !== str;
  const prevChars = prevStrRef.current.split('');
  const chars = str.split('');

  useEffect(() => {
    prevStrRef.current = str;
  }, [str]);

  return (
    <span
      className={`inline-flex items-baseline tabular-nums ${className}`}
      aria-label={ariaLabel ?? str}
    >
      {chars.map((char, idx) => {
        const isDigit = /\d/.test(char);
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${char}`} className="inline-block" aria-hidden="true">
              {char}
            </span>
          );
        }
        const digitChanged = changed && prevChars[idx] !== char;
        return (
          <span
            key={`col-${idx}`}
            aria-hidden="true"
            className="relative inline-flex h-[1.06em] w-[0.64em] justify-center overflow-hidden align-baseline"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={char}
                initial={digitChanged ? { y: '68%', opacity: 0 } : false}
                animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-68%', opacity: 0 }}
                transition={SPRING_UI}
                className="inline-block leading-none will-change-transform"
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}

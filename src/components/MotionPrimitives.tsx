import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

export const AFTER_EASE = [0.16, 1, 0.3, 1] as const;

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  className?: string;
  format?: (val: number) => string;
}

/**
 * Smoothly interpolates integer telemetry counters while honoring
 * prefers-reduced-motion and keeping layout stable with tabular numerals.
 */
export function AnimatedNumber({
  value,
  duration = 420,
  className = "",
  format = (v) => v.toLocaleString(),
}: AnimatedNumberProps) {
  const prefersReduced = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const previousRef = useRef(value);

  useEffect(() => {
    const startValue = previousRef.current;
    const targetValue = Number.isFinite(value) ? value : 0;

    if (prefersReduced || startValue === targetValue || duration <= 0) {
      previousRef.current = targetValue;
      setDisplayValue(targetValue);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // Exponential ease-out matching AFTER_EASE feel
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const next = Math.round(startValue + (targetValue - startValue) * eased);
      setDisplayValue(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        previousRef.current = targetValue;
        setDisplayValue(targetValue);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      previousRef.current = targetValue;
    };
  }, [value, duration, prefersReduced]);

  return <span className={`tabular-nums ${className}`}>{format(displayValue)}</span>;
}

interface StaggerCardProps {
  children: React.ReactNode;
  index?: number;
  className?: string;
  hoverLift?: boolean;
}

export function StaggerCard({
  children,
  index = 0,
  className = "",
  hoverLift = true,
}: StaggerCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.24,
        ease: AFTER_EASE,
        delay: Math.min(index * 0.04, 0.24),
      }}
      whileHover={hoverLift ? { y: -2 } : undefined}
      className={className}
    >
      {children}
    </motion.div>
  );
}

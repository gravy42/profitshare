import { useState } from 'react';
import { readTheme, saveTheme, THEME_LABELS, type ThemeChoice } from '../theme';

/** Night / Day / System as three keys; the chosen one is the painted key, pressed. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<ThemeChoice>(() => readTheme());
  const choose = (t: ThemeChoice) => {
    saveTheme(t);
    setTheme(t);
  };
  return (
    <span className="themeswitch" role="radiogroup" aria-label="Look">
      {(['dark', 'light', 'system'] as ThemeChoice[]).map(t => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          className="btn ghost small"
          onClick={() => choose(t)}
          title={
            t === 'system'
              ? 'Follow the system setting'
              : t === 'dark'
                ? "Night: midnight and periwinkle, the film's look"
                : 'Day: paper and ink'
          }
        >
          {THEME_LABELS[t]}
        </button>
      ))}
    </span>
  );
}

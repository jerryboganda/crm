'use client';

import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

/** A folded list to tick any number of. */
export function Several({
  label,
  options,
  chosen,
  disabled,
  onChange,
}: {
  label: string;
  options: { value: string; name: string }[];
  chosen: string[];
  disabled?: boolean;
  onChange: (chosen: string[]) => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  // Something chosen earlier stays visible even when no customer has it any more.
  const all = [
    ...options,
    ...chosen
      .filter((value) => !options.some((option) => option.value === value))
      .map((value) => ({ value, name: value })),
  ];
  if (!all.length) return null;
  return (
    <details>
      <summary>
        {label}
        {chosen.length > 0 && (
          <span className="small muted">&nbsp;· {fill(t.chosenCount, { count: count(chosen.length) })}</span>
        )}
      </summary>
      <fieldset disabled={disabled}>
        <legend className="sr-only">{label}</legend>
        <div className="row">
          {all.map(({ value, name }) => (
            <label className="toggle" key={value}>
              <input
                type="checkbox"
                checked={chosen.includes(value)}
                onChange={(event) =>
                  onChange(event.target.checked ? [...chosen, value] : chosen.filter((one) => one !== value))
                }
              />
              <bdi>{name}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
    </details>
  );
}

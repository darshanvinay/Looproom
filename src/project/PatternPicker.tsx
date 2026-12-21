import type { Dispatch } from 'react';
import type { TrackSource } from '../engine';
import { newPatternId, type ProjectAction, type ProjectState } from './projectState';

interface PatternPickerProps {
  source: TrackSource;
  label: string;
  project: ProjectState;
  dispatch: Dispatch<ProjectAction>;
}

/** Chooses which pattern an editor has open, and adds new ones. */
export function PatternPicker({ source, label, project, dispatch }: PatternPickerProps) {
  const patterns = project.patterns.filter((p) => p.source === source);
  const add = (copy: boolean) => dispatch({ type: 'addPattern', id: newPatternId(), source, copy });
  const button = 'rounded-md bg-neutral-800 px-3 py-1.5 hover:bg-neutral-700';
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <label className="flex items-center gap-2">
        <span className="text-neutral-400">{label}</span>
        <select
          value={project.openPatternIds[source]}
          onChange={(e) => dispatch({ type: 'openPattern', id: e.target.value })}
          className="min-w-32 rounded-md bg-neutral-800 px-2 py-1.5 font-semibold"
        >
          {patterns.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className={button} onClick={() => add(false)}>
        New
      </button>
      <button type="button" className={button} onClick={() => add(true)}>
        Duplicate
      </button>
    </div>
  );
}

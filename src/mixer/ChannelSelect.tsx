import { MASTER_ID } from '../engine';
import type { ProjectDispatch } from '../history/useProjectHistory';
import type { ProjectState } from '../project/projectState';
import { FOCUS, LCD } from '../ui/styles';
import { MAX_CHANNELS, colorOf, newChannelId } from './mixerState';
import type { RouteSource } from './routing';

interface ChannelSelectProps {
  project: ProjectState;
  dispatch: ProjectDispatch;
  source: RouteSource & { kind: 'melody' | 'drum' };
  /** Names the channel made for it. */
  name: string;
}

const TRACK = 'track';
const NEW = 'new';

/** Which mixer channel a melody or drum sound plays through. */
export function ChannelSelect({ project, dispatch, source, name }: ChannelSelectProps) {
  const { mixer, patterns } = project;
  const pattern = source.kind === 'melody' ? patterns.find((p) => p.id === source.id) : undefined;
  const own = source.kind === 'drum' ? mixer.drumRoutes[source.id] : pattern?.source === 'melody' ? pattern.channelId : undefined;

  const choose = (value: string) => {
    if (value !== NEW) return dispatch({ type: 'route', source, channelId: value === TRACK ? null : value });
    const id = newChannelId();
    const color = colorOf(source.kind === 'drum' ? 'drums' : 'melody');
    dispatch([{ type: 'mixer', action: { type: 'addChannel', id, name, color } }, { type: 'route', source, channelId: id }], 'new channel');
  };

  return (
    <label className="block" title="Where this sound goes in the mixer">
      <span className="mb-1 block text-xs text-quiet">Mixer channel</span>
      <select
        aria-label={`Mixer channel of ${name}`}
        value={own ?? TRACK}
        onChange={(e) => choose(e.target.value)}
        className={`h-7 w-full truncate px-1.5 text-xs ${LCD} ${FOCUS}`}
      >
        <option value={TRACK}>Same as its track</option>
        <option value={NEW} disabled={mixer.channels.length >= MAX_CHANNELS}>
          New channel
        </option>
        {mixer.channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        <option value={MASTER_ID}>Master</option>
      </select>
    </label>
  );
}

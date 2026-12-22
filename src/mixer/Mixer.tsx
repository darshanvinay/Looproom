import type { ReactNode } from 'react';
import { TRACK_STYLES } from '../arrangement/trackStyles';
import type { TrackMix } from '../engine';
import type { ProjectDispatch } from '../history/useProjectHistory';
import type { ProjectState } from '../project/projectState';
import { INSTRUMENTS } from '../sequencer/instruments';
import { MuteLight } from '../ui/MuteLight';
import { FOCUS } from '../ui/styles';

interface MixerProps {
  project: ProjectState;
  dispatch: ProjectDispatch;
}

/**
 * The project's volumes, side by side. It holds no state of its own: the drum
 * strips are the channel rack's volumes, and the track strips are the
 * arrangement's mix, which the engine applies in song mode only.
 */
export function Mixer({ project, dispatch }: MixerProps) {
  const { sequencer, arrangement } = project;
  return (
    <div className="flex min-h-0 flex-1 overflow-x-auto">
      <div className="flex" role="group" aria-label="Mixer tracks">
        {arrangement.tracks.map((track) => {
          const setMix = (mix: Partial<TrackMix>) =>
            dispatch({ type: 'arrangement', action: { type: 'setTrackMix', trackId: track.id, mix } });
          return (
            <Strip
              key={track.id}
              name={track.name}
              label={`${track.name} track volume`}
              colorClass={TRACK_STYLES[track.source].solid}
              volume={track.volume}
              onVolumeChange={(volume) => setMix({ volume })}
              main
            >
              <MuteLight name={track.name} muted={track.muted} onChange={(muted) => setMix({ muted })} />
              <button
                type="button"
                aria-label={`Solo ${track.name}`}
                aria-pressed={track.soloed}
                title={`Solo ${track.name}`}
                onClick={() => setMix({ soloed: !track.soloed })}
                className={`h-5 w-6 rounded-sm text-xs font-bold ${FOCUS} ${
                  track.soloed ? 'bg-solo text-on-accent' : 'bg-lcd text-quiet hover:text-ink'
                }`}
              >
                S
              </button>
            </Strip>
          );
        })}
      </div>
      <div className="flex border-l-[6px] border-edge" role="group" aria-label="Mixer drum sounds">
        {INSTRUMENTS.map(({ id, label }) => (
          <Strip
            key={id}
            name={label}
            label={`${label} mixer volume`}
            colorClass="bg-drums"
            volume={sequencer.volumes[id] ?? 0}
            onVolumeChange={(volume) =>
              dispatch({ type: 'sequencer', action: { type: 'setVolume', instrument: id, volume } })
            }
          />
        ))}
      </div>
    </div>
  );
}

interface StripProps {
  name: string;
  label: string;
  colorClass: string;
  volume: number;
  onVolumeChange: (volume: number) => void;
  /** A whole track rather than one sound in it. */
  main?: boolean;
  children?: ReactNode;
}

function Strip({ name, label, colorClass, volume, onVolumeChange, main = false, children }: StripProps) {
  return (
    <div
      className={`flex w-[84px] shrink-0 flex-col items-center gap-2 border-r border-edge pb-2 ${main ? 'bg-raised' : 'bg-[#414d55]'}`}
    >
      <div className={`h-1 w-full ${colorClass}`} />
      <span className="font-semibold">{name}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        aria-label={label}
        value={volume}
        onChange={(e) => onVolumeChange(Number(e.target.value))}
        className={`fader min-h-0 flex-1 rounded ${FOCUS}`}
      />
      <span className="font-lcd text-sm">{Math.round(volume * 100)}</span>
      <div className="flex h-6 items-center gap-1">{children}</div>
    </div>
  );
}

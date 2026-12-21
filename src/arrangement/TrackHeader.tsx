import type { TrackMix } from '../engine';
import { Icon } from '../ui/Icon';
import { MuteLight } from '../ui/MuteLight';
import { FOCUS } from '../ui/styles';
import type { ArrangementTrack } from './arrangementState';
import { HEADER_WIDTH, TRACK_HEIGHT } from './geometry';
import { TRACK_STYLES } from './trackStyles';

interface TrackHeaderProps {
  track: ArrangementTrack;
  onMixChange: (mix: Partial<TrackMix>) => void;
  /** Given when the track is empty and can be removed. */
  onRemove?: () => void;
}

/** Name and mute light. Volume and solo are in the mixer. */
export function TrackHeader({ track, onMixChange, onRemove }: TrackHeaderProps) {
  const { name, muted, soloed } = track;
  return (
    <div
      role="group"
      aria-label={`${name} track`}
      className="sticky left-0 z-20 flex shrink-0 items-center gap-2 border-r-2 border-b border-edge bg-[#4c5963] pr-1.5"
      style={{ width: HEADER_WIDTH, height: TRACK_HEIGHT }}
    >
      <div className={`h-full w-1 shrink-0 ${TRACK_STYLES[track.source].solid}`} />
      <span className="mr-auto truncate font-semibold">{name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          title="Remove this empty track"
          onClick={onRemove}
          className={`flex h-6 w-6 items-center justify-center rounded text-quiet hover:bg-raised-hi hover:text-ink ${FOCUS}`}
        >
          <Icon name="close" size={12} />
        </button>
      )}
      {soloed && <span className="text-xs font-semibold text-solo">Solo</span>}
      <MuteLight name={name} muted={muted} onChange={(next) => onMixChange({ muted: next })} />
    </div>
  );
}

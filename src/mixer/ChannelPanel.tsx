import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { MASTER_ID } from '../engine';
import type { ProjectDispatch } from '../history/useProjectHistory';
import type { ProjectState } from '../project/projectState';
import { Icon } from '../ui/Icon';
import { FOCUS, LCD, RAISED } from '../ui/styles';
import { CHANNEL_COLORS, COLOR_NAMES, MAX_NAME_LENGTH, type ChannelChange, type MixerChannel, type MixerSend } from './mixerState';
import { SendAmounts } from './SendAmounts';
import { routedSources, type RoutedSource } from './routing';

interface ChannelPanelProps {
  project: ProjectState;
  dispatch: ProjectDispatch;
  /** A channel or a send. Undefined for the Master. */
  channel: MixerChannel | MixerSend | undefined;
  nameField: RefObject<HTMLInputElement | null>;
  /** Its effects, shown under its name. */
  children: ReactNode;
}

const keyOf = ({ source }: RoutedSource) => `${source.kind}:${source.id}`;
const GROUPS = [
  ['Tracks', 'track'],
  ['Drum sounds', 'drum'],
  ['Melodies', 'melody'],
] as const;

/** The selected channel: its name, colour and effects, its sends, and what plays through it. */
export function ChannelPanel({ project, dispatch, channel, nameField, children }: ChannelPanelProps) {
  const { channels, sends } = project.mixer;
  const id = channel?.id ?? MASTER_ID;
  const isSend = sends.some((s) => s.id === id);
  const setAmount = (channelId: string, sendId: string, amount: number) =>
    dispatch({ type: 'mixer', action: { type: 'setSendAmount', channelId, sendId, amount } });
  const sources = routedSources(project);
  const here = sources.filter((s) => s.channelId === id);
  const elsewhere = sources.filter((s) => s.channelId !== id);
  const send = ({ source }: RoutedSource, channelId: string | null) => dispatch({ type: 'route', source, channelId });
  const change = (next: ChannelChange) => channel && dispatch({ type: 'mixer', action: { type: 'setChannel', id: channel.id, change: next } });

  return (
    <aside aria-label="Selected channel" className="flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-l-2 border-edge bg-[#3b464e] p-3">
      {channel ? (
        <>
          <NameField key={channel.id} name={channel.name} field={nameField} onRename={(name) => change({ name })} />
          <div role="group" aria-label="Channel colour" className="flex shrink-0 gap-1">
            {COLOR_NAMES.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                aria-pressed={channel.color === color}
                onClick={() => change({ color })}
                className={`h-5 w-5 rounded border border-edge aria-pressed:ring-2 aria-pressed:ring-ink ${FOCUS}`}
                style={{ background: CHANNEL_COLORS[color] }}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="text-[15px] font-semibold">Master</p>
          <p className="text-xs text-quiet">Every channel ends up here.</p>
        </>
      )}

      {children}

      {channel && isSend && channel.effects.length === 0 && (
        <p role="note" className="text-xs text-quiet">
          Without an effect, this only makes its channels louder.
        </p>
      )}
      {isSend && (
        <SendAmounts
          title="Sent here"
          rows={channels.map((c) => ({
            id: c.id,
            name: c.name,
            label: `${c.name} amount`,
            amount: c.sends.find((s) => s.id === id)?.amount ?? 0,
          }))}
          onChange={(channelId, amount) => setAmount(channelId, id, amount)}
        />
      )}
      {channel && 'sends' in channel && sends.length > 0 && (
        <SendAmounts
          title="Sends"
          rows={sends.map(({ id: sendId, name }) => ({
            id: sendId,
            name,
            label: `Send to ${name}`,
            amount: channel.sends.find((s) => s.id === sendId)?.amount ?? 0,
          }))}
          onChange={(sendId, amount) => setAmount(id, sendId, amount)}
        />
      )}

      {!isSend && (
        <section aria-label="Playing here">
          <h3 className="mb-1 text-xs text-quiet">{channel ? 'Playing here' : 'Playing here without a channel'}</h3>
          <ul>
            {here.map((s) => (
              <li key={keyOf(s)} className="flex h-7 items-center gap-2">
                <span className="truncate">{s.name}</span>
                {s.muted && <span className="text-xs whitespace-nowrap text-quiet">muted on the playlist</span>}
                {(channel || s.source.kind !== 'track') && (
                  <button
                    type="button"
                    aria-label={`Take ${s.name} out`}
                    title={s.source.kind === 'track' ? 'Send it straight to the Master' : "Send it back to its track's channel"}
                    onClick={() => send(s, null)}
                    className={`ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded text-quiet hover:bg-raised-hi hover:text-ink ${FOCUS}`}
                  >
                    <Icon name="close" size={11} />
                  </button>
                )}
              </li>
            ))}
            {here.length === 0 && <li className="text-xs text-quiet">Nothing</li>}
          </ul>
          <select
            aria-label="Send something here"
            value=""
            onChange={(e) => {
              const chosen = elsewhere.find((s) => keyOf(s) === e.target.value);
              if (chosen) send(chosen, id);
            }}
            className={`mt-1 h-7 w-full px-1.5 text-xs ${LCD} ${FOCUS}`}
          >
            <option value="">Send something here…</option>
            {GROUPS.map(([label, kind]) => (
              <optgroup key={kind} label={label}>
                {elsewhere
                  .filter((s) => s.source.kind === kind)
                  .map((s) => (
                    <option key={keyOf(s)} value={keyOf(s)}>
                      {s.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </section>
      )}

      {channel && (
        <button
          type="button"
          title={isSend ? 'Its channels go on playing without it' : "What plays through it goes to the Master, or back to its track's channel"}
          onClick={() => dispatch({ type: 'mixer', action: { type: isSend ? 'removeSend' : 'removeChannel', id: channel.id } })}
          className={`mt-auto h-7 shrink-0 ${RAISED} ${FOCUS}`}
        >
          {isSend ? 'Delete send' : 'Delete channel'}
        </button>
      )}
    </aside>
  );
}

/** Renames when the field is left or Enter is pressed, so it is one step to undo. */
function NameField({ name, field, onRename }: { name: string; field: RefObject<HTMLInputElement | null>; onRename: (name: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = () => {
    const next = text.trim();
    if (next && next !== name) onRename(next);
    else setText(name);
  };
  return (
    <input
      ref={field}
      type="text"
      aria-label="Channel name"
      maxLength={MAX_NAME_LENGTH}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') setText(name);
      }}
      className={`h-8 w-full shrink-0 px-2 text-[15px] ${LCD} ${FOCUS}`}
    />
  );
}

import { Knob } from '../ui/Knob';
import { formatPercent } from './effectControls';

interface SendAmountsProps {
  title: string;
  /** One knob each: the sends of a channel, or the channels that feed a send. */
  rows: readonly { id: string; name: string; label: string; amount: number }[];
  onChange: (id: string, amount: number) => void;
}

/** How much goes from channels to send channels. */
export function SendAmounts({ title, rows, onChange }: SendAmountsProps) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-xs text-quiet">{title}</h3>
      <ul>
        {rows.map(({ id, name, label, amount }) => (
          <li key={id} className="flex h-8 items-center gap-2">
            <Knob label={label} value={amount} text={formatPercent(amount)} onChange={(next) => onChange(id, next)} onReset={() => onChange(id, 0)} size={24} />
            <span className="mr-auto truncate">{name}</span>
            <span aria-hidden className={`font-lcd text-xs ${amount === 0 ? 'text-quiet' : ''}`}>
              {formatPercent(amount)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

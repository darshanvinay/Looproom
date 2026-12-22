/**
 * Describes plain data once, for the two things done with it: clamping what
 * the user edits (`fitShape`), and checking what a file contains
 * (`readShape`). Both drop fields the description doesn't name.
 */
export type Shape =
  | { kind: 'number'; min: number; max: number }
  | { kind: 'choice'; options: readonly string[] }
  | { kind: 'flag' }
  | { kind: 'list'; of: Shape; max: number }
  | { kind: 'fields'; fields: Readonly<Record<string, Shape>> }
  /** The field may be left out. */
  | { kind: 'optional'; of: Shape };

export const between = ([min, max]: readonly [min: number, max: number]): Shape => ({ kind: 'number', min, max });
export const oneOf = (options: readonly string[]): Shape => ({ kind: 'choice', options });
export const flag: Shape = { kind: 'flag' };
export const listOf = (of: Shape, max: number): Shape => ({ kind: 'list', of, max });
export const fields = (all: Readonly<Record<string, Shape>>): Shape => ({ kind: 'fields', fields: all });
export const optional = (of: Shape): Shape => ({ kind: 'optional', of });

/** The value with every number inside its limits. For values whose type already fits. */
export function fitShape<T>(shape: Shape, value: T): T {
  return convert(shape, value, '', (_problem, repaired) => repaired) as T;
}

/** The value, if it fits. Calls `fail` with what is wrong if it doesn't. */
export function readShape(shape: Shape, value: unknown, path: string, fail: (problem: string) => never): unknown {
  return convert(shape, value, path, fail);
}

type OnProblem = (problem: string, repaired: unknown) => unknown;

function convert(shape: Shape, value: unknown, path: string, onProblem: OnProblem): unknown {
  switch (shape.kind) {
    case 'number': {
      const { min, max } = shape;
      if (typeof value === 'number' && value >= min && value <= max) return value;
      const repaired = typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
      return onProblem(`${path} is not from ${min} to ${max}`, repaired);
    }
    case 'choice':
      return shape.options.includes(value as string) ? value : onProblem(`${path} is not a known choice`, value);
    case 'flag':
      return typeof value === 'boolean' ? value : onProblem(`${path} is not true or false`, false);
    case 'list':
      if (!Array.isArray(value) || value.length > shape.max) return onProblem(`${path} is not a list of up to ${shape.max}`, value);
      return value.map((item, i) => convert(shape.of, item, `${path}[${i}]`, onProblem));
    case 'fields': {
      if (typeof value !== 'object' || value === null) return onProblem(`${path} is not an object`, value);
      const result: Record<string, unknown> = {};
      for (const [name, field] of Object.entries(shape.fields)) {
        const item = (value as Record<string, unknown>)[name];
        if (field.kind === 'optional' && item === undefined) continue;
        result[name] = convert(field, item, `${path}.${name}`, onProblem);
      }
      return result;
    }
    case 'optional':
      return convert(shape.of, value, path, onProblem);
  }
}

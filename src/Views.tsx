/** The second row of navigation inside a place. */
export function Views<T extends string>({
  label,
  list,
  value,
  select,
}: {
  label: string;
  list: readonly (readonly [T, string])[];
  value: T;
  select: (value: T) => void;
}) {
  return (
    <nav className="views" aria-label={label}>
      {list.map(([key, name]) => (
        <button
          key={key}
          aria-current={key === value ? "page" : undefined}
          onClick={() => select(key)}
        >
          {name}
        </button>
      ))}
    </nav>
  );
}

/** The icon of the app: the display with six keys, one of them lit. */
export function Logo({ size = 30 }: { size?: number }) {
  const keys = [[6.5, 6], [31, 6], [6.5, 19.5], [18.75, 19.5], [31, 19.5]];
  return (
    <svg aria-hidden width={size} height={(size * 40) / 48} viewBox="0 0 48 40">
      <rect x=".5" y=".5" width="47" height="39" rx="8.5" fill="#e3e0da" stroke="#0000003d" />
      <rect x="3" y="3" width="42" height="30.5" rx="4.5" fill="#16181c" />
      {keys.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="10.5" height="10.5" rx="2.2" fill="#5c6470" />)}
      <rect x="18.75" y="6" width="10.5" height="10.5" rx="2.2" fill="#ffb454" />
    </svg>
  );
}

/** Our own drawings on a grid of 24, one stroke each. A name in `turning` points the other way in Arabic. */
const paths = {
  today: 'M4 13a8 8 0 1 1 8 8M12 8v5l3 2',
  inbox: 'M4 5h16v11h-9l-5 4v-4H4z',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 1.7-2M4 12l1 1 1.7-2M4 18l1 1 1.7-2',
  comments: 'M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.7-4.6A7.5 7.5 0 1 1 20 11.5M9 10h6M9 13.5h4',
  customers:
    'M4 20c0-4 3-6 6-6s6 2 6 6M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 5a3.5 3.5 0 0 1 0 6.5c2.5.5 4 2.5 4 5',
  cases: 'M6 21V4h12l-2.5 4.5L18 13H6',
  sales: 'M4 12.5V5h7.5L20 13.5 12.5 21zM8.5 9.5v.01',
  shift: 'M5 7h14v13H5zM8 4v4M16 4v4M9 13.5l2.2 2.2 4.3-4.4',
  overview: 'M4 19h16M5 15l4-5 4 3 6-8',
  settings:
    'M4 7h9M17 7h3M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M4 17h3M11 17h9M9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  more: 'M5 7h14M5 12h14M5 17h14',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5L20 20',
  filter: 'M4 6h16M7 12h10M10 18h4',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  up: 'M12 20V5M6 11l6-6 6 6',
  down: 'M12 4v15M6 13l6 6 6-6',
  archive: 'M4 5h16v4H4zM5.5 9v11h13V9M10 13h4',
  exchange: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  dials: 'M7 4v7M7 15v5M12 4v2M12 10v10M17 4v9M17 17v3M5 13h4M10 8h4M15 15h4',
  gauge: 'M4 17a8.5 8.5 0 1 1 16 0M12 15l4-5M12 15.5v.01',
  chevron: 'M9 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  arrow: 'M4 12h15M13 6l6 6-6 6',
  reply: 'M10 6L4 12l6 6M4 12h9c4 0 7 2 7 6',
  send: 'M4 5l17 7-17 7 3-7zM7 12h7',
  attach: 'M19 11.5l-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4l8-8a3 3 0 0 1 4.3 4.3l-8 8a1.5 1.5 0 0 1-2.1-2.1l7-7',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  play: 'M8 5l11 7-11 7z',
  learn:
    'M12 6.5C10 5 7 4.5 3.5 4.8v13.4c3.5-.3 6.5.2 8.5 1.8 2-1.6 5-2.1 8.5-1.8V4.8C17 4.5 14 5 12 6.5zM12 6.5V20',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5.5l3.5 2',
  calendar: 'M4 6h16v14H4zM8 3v5M16 3v5M4 11h16',
  phone: 'M5 4h4l2 5-2.5 2a12 12 0 0 0 5 5l2-2.5 4.5 2V20h-1A15 15 0 0 1 4 5z',
  mail: 'M3.5 6h17v13h-17zM4 7l8 6.5L20 7',
  link: 'M10 14a4 4 0 0 0 5.7 0l3.5-3.5a4 4 0 0 0-5.7-5.7L12.5 6M14 10a4 4 0 0 0-5.7 0l-3.5 3.5a4 4 0 0 0 5.7 5.7l1-1',
  open: 'M14 4h6v6M20 4l-9 9M10 5H4v15h15v-6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9v.01',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5',
  download: 'M12 4v11M7 10.5l5 5 5-5M4 20h16',
  upload: 'M12 16V5M7 9.5l5-5 5 5M4 20h16',
  print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  edit: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10.5 11v5M13.5 11v5',
  undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H8',
  refresh: 'M19.5 9A8 8 0 0 0 5 8M4.5 4v4.5H9M4.5 15A8 8 0 0 0 19 16M19.5 20v-4.5H15',
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17v.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v5M12 8v.01',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.01',
  lock: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3M12 14.5v2',
  shield: 'M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8M11 12.5L19.5 4M16 7.5l3 3',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  users:
    'M4 20c0-4 3-6 6-6s6 2 6 6M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 5a3.5 3.5 0 0 1 0 6.5c2.5.5 4 2.5 4 5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5c0-4 3.5-6 7.5-6s7.5 2 7.5 6',
  leave: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  building: 'M5 21V4h9v17M14 10h5v11M3 21h18M8.5 8h2M8.5 12h2M8.5 16h2',
  palette:
    'M12 3.5a8.5 8.5 0 1 0 0 17c1.5 0 2-1 1.5-2.2-.6-1.5.3-2.8 2-2.8h2c2 0 3-1.5 3-3.5 0-5-4-8.5-8.5-8.5M8 11v.01M11 7.5v.01M15.5 8.5v.01',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
  tag: 'M4 12.5V5h7.5L20 13.5 12.5 21zM8.5 9.5v.01',
  box: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  card: 'M3.5 6h17v13h-17zM3.5 10.5h17M7 15h3',
  coins:
    'M9 12a5.5 3 0 1 0 0-6 5.5 3 0 0 0 0 6M3.5 9v5c0 1.7 2.5 3 5.5 3M9.5 15a5.5 3 0 1 0 11 0 5.5 3 0 0 0-11 0M9.5 15v3c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-3',
  chart: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9M12 12v.01',
  draft: 'M4 19c3-9 8-14 16-15-1 8-6 12-13 12M4 19l7-8',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  history: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5M12 8v4.5l3 1.8',
  eye: 'M2.5 12C5 7.5 8.5 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-6 6.5-9.5 6.5S5 16.5 2.5 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  chat: 'M4 5h16v11h-9l-5 4v-4H4zM8 9h8M8 12.5h5',
  megaphone: 'M4 10v4l3 .5 10 5V4.5L7 9.5zM7 9.5v5M9 15.5l1 4.5h2.5M20.5 10.5v3',
  star: 'M12 4l2.5 5.2 5.5.8-4 4 1 5.7-5-2.7-5 2.7 1-5.7-4-4 5.5-.8z',
  flag: 'M6 21V4h12l-2.5 4.5L18 13H6',
  steps: 'M4 19h5v-5h5V9h5V4',
  route:
    'M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 8.5v3c0 3 2 4 4 4h5.5',
  join: 'M5 5c0 7 14 7 14 14M19 5c0 3-2.5 4.5-5 6M5 19c0-3 2.5-4.5 5-6',
  language: 'M4 6h9M8.5 4v2M11 6c-.5 4-3.5 7-7 8.5M6 9c1 2.5 3 4.5 6 5.5M12.5 20l4-10 4 10M14 16.5h5',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5',
  device: 'M4 5h16v11H4zM9 20h6M12 16v4',
  mobile: 'M7 3h10v18H7zM11 18h2',
  rail: 'M4 5h16v14H4zM10 5v14',
  drag: 'M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01',
} as const;
export type IconName = keyof typeof paths;
const turning = new Set<IconName>([
  'chevron',
  'back',
  'arrow',
  'reply',
  'send',
  'undo',
  'leave',
  'open',
  'rail',
]);

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      className={`icon icon-${name} ${turning.has(name) ? 'turns' : ''}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

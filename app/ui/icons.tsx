const paths = {
  today: 'M4 13a8 8 0 1 1 8 8M12 8v5l3 2',
  inbox: 'M4 5h16v11h-9l-5 4v-4H4z',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 1.700-2M4 12l1 1 1.700-2M4 18l1 1 1.700-2',
  comments: 'M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.700-4.600A7.500 7.500 0 1 1 20 11.500M9 10h6M9 13.500h4',
  customers:
    'M4 20c0-4 3-6 6-6s6 2 6 6M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 5a3.5 3.5 0 0 1 0 6.5c2.500.500 4 2.500 4 5',
  cases: 'M6 21V4h12l-2.500 4.500L18 13H6',
  sales: 'M4 12.500V5h7.500L20 13.500 12.500 21zM8.500 9.500v.01',
  shift: 'M5 7h14v13H5zM8 4v4M16 4v4M9 13.500l2.200 2.200 4.300-4.400',
  overview: 'M4 19h16M5 15l4-5 4 3 6-8',
  settings:
    'M4 7h9M17 7h3M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M4 17h3M11 17h9M9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5',
  more: 'M5 7h14M5 12h14M5 17h14',
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const artwork = [
  {
    "name": "Fortune Tiger",
    "code": "local-pg-126",
    "cover": "/games/nacional-clean-v4/fortune-tiger.png?v=official-2"
  },
  {
    "name": "Fortune Ox",
    "code": "local-pg-98",
    "cover": "/games/nacional-clean-v4/fortune-ox.png?v=official-2"
  },
  {
    "name": "Fortune Dragon",
    "code": "local-pg-1695365",
    "cover": "/games/nacional-clean-v4/fortune-dragon.png?v=official-2"
  },
  {
    "name": "Fortune Rabbit",
    "code": "local-pg-1543462",
    "cover": "/games/nacional-clean-v4/fortune-rabbit.png?v=official-2"
  },
  {
    "name": "Fortune Mouse",
    "code": "local-pg-68",
    "cover": "/games/nacional-clean-v4/fortune-mouse.png?v=official-2"
  },
  {
    "name": "Bikini Paradise",
    "code": "local-pg-69",
    "cover": "/games/nacional-clean-v4/bikini-paradise.png?v=official-2"
  },
  {
    "name": "Jungle Delight",
    "code": "local-pg-40",
    "cover": "/games/nacional-clean-v4/jungle-delight.png?v=official-2"
  },
  {
    "name": "Ganesha Gold",
    "code": "local-pg-42",
    "cover": "/games/nacional-clean-v4/ganesha-gold.png?v=official-2"
  },
  {
    "name": "Double Fortune",
    "code": "local-pg-48",
    "cover": "/games/nacional-clean-v4/double-fortune.png?v=official-2"
  },
  {
    "name": "Dragon Tiger Luck",
    "code": "local-pg-63",
    "cover": "/games/nacional-clean-v4/dragon-tiger-luck.png?v=official-2"
  },
  {
    "name": "Butterfly Blossom",
    "code": "local-pg-125",
    "cover": "/games/nacional-clean-v4/butterfly-blossom.png?v=official-2"
  }
];
export function getBrandedGameCover(name, code) {
  const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const normalized = normalize(name);
  const key = String(code || name || '').trim().toLowerCase();
  const match = artwork.find(g => g.code === key || g.code.slice(9) === key || g.code.replace('local-', '') === key || normalize(g.name) === normalize(key)) || artwork.find(g => normalize(g.name) === normalized);
  if (match) return match.cover;
  if (normalized === 'medusasstone' || normalized === 'medusastone') return '/games/medusas-stone.png?v=official-2';
  return undefined;
}

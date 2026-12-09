const artwork = [
  {
    "name": "Fortune Tiger",
    "code": "local-pg-126",
    "cover": "/games/nacional-clean-v4/fortune-tiger.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Fortune Ox",
    "code": "local-pg-98",
    "cover": "/games/nacional-clean-v4/fortune-ox.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Fortune Dragon",
    "code": "local-pg-1695365",
    "cover": "/games/nacional-clean-v4/fortune-dragon.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Fortune Rabbit",
    "code": "local-pg-1543462",
    "cover": "/games/nacional-clean-v4/fortune-rabbit.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Fortune Mouse",
    "code": "local-pg-68",
    "cover": "/games/nacional-clean-v4/fortune-mouse.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Bikini Paradise",
    "code": "local-pg-69",
    "cover": "/games/nacional-clean-v4/bikini-paradise.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Jungle Delight",
    "code": "local-pg-40",
    "cover": "/games/nacional-clean-v4/jungle-delight.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Ganesha Gold",
    "code": "local-pg-42",
    "cover": "/games/nacional-clean-v4/ganesha-gold.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Double Fortune",
    "code": "local-pg-48",
    "cover": "/games/nacional-clean-v4/double-fortune.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Dragon Tiger Luck",
    "code": "local-pg-63",
    "cover": "/games/nacional-clean-v4/dragon-tiger-luck.png?v=pix-da-sorte-revisao-5"
  },
  {
    "name": "Butterfly Blossom",
    "code": "local-pg-125",
    "cover": "/games/nacional-clean-v4/butterfly-blossom.png?v=pix-da-sorte-revisao-5"
  }
];
export function getBrandedGameCover(name: string, code?: string): string | undefined {
  const normalize = (value: string) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const normalized = normalize(name);
  const key = String(code || name || '').trim().toLowerCase();
  const match = artwork.find(g => g.code === key || g.code.slice(9) === key || g.code.replace('local-', '') === key || normalize(g.name) === normalize(key)) || artwork.find(g => normalize(g.name) === normalized);
  if (match) return match.cover;
  if (normalized === 'medusasstone' || normalized === 'medusastone') return '/games/medusas-stone.png?v=pix-da-sorte-revisao-5';
  return undefined;
}

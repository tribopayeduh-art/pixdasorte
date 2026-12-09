import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Preserve the approved artwork instead of regenerating a different wordmark.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brand = path.join(root, 'public', 'brand');
for (const kind of ['logo', 'icon']) {
  const png = await fs.readFile(path.join(brand, `mandabet-${kind}.png`));
  const { width, height } = await sharp(png).metadata();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" xlink:href="data:image/png;base64,${png.toString('base64')}"/></svg>`;
  for (const name of ['mandabet', 'nacionalbet', 'zerobet']) {
    if (name !== 'mandabet') await fs.writeFile(path.join(brand, `${name}-${kind}.png`), png);
    await fs.writeFile(path.join(brand, `${name}-${kind}.svg`), svg);
  }
}
console.log('Official Manda Bet logo and compatibility assets updated.');

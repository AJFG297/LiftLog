import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

// brand-icons.json is the one list of app icon colours: this script, the Expo config plugin and the
// in-app picker read it, and the native modules mirror it (app-icon.spec.ts checks they agree).
const catalog = JSON.parse(await readFile(new URL('../brand-icons.json', import.meta.url), 'utf8'));
const defaultVariant = catalog.variants.find((variant) => variant.key === catalog.defaultKey);
const alternates = catalog.variants.filter((variant) => variant.key !== catalog.defaultKey);

const paper = defaultVariant.foreground;
const brand = defaultVariant.background;
const iconViewBox = '0 0 1024 1024';
const icon = { name: 'icon', size: 1024, color: paper, background: brand };
const assets = [
  icon,
  { name: 'icon_foreground', size: 432, color: paper },
  { name: 'icon_monochrome', size: 432, color: '#000000' },
  { name: 'splash', size: 432, color: brand },
  { name: 'notification', size: 96, color: '#FFFFFF', viewBox: '282 262 496 496' },
];

// Alternate launcher icons. The adaptive foreground is shared with the default unless the mark's colour
// differs (Paper draws a vermilion mark), so only those variants get their own foreground.
const alternateAssets = alternates.flatMap((variant) => [
  { name: `app-icons/icon-${variant.key}`, size: 1024, color: variant.foreground, background: variant.background },
  {
    name: `app-icons/icon-${variant.key}-legacy`,
    size: 192,
    color: variant.foreground,
    background: variant.background,
  },
  ...(variant.foreground !== defaultVariant.foreground
    ? [{ name: `app-icons/icon-foreground-${variant.key}`, size: 432, color: variant.foreground }]
    : []),
]);

function renderSvg({ size, color, background, viewBox = iconViewBox }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">
${background ? `  <rect width="1024" height="1024" fill="${background}"/>\n` : ''}  <path d="M 346 298 H 716 Q 730 298 725 311 L 690 393 Q 686 404 674 404 H 346 Q 334 404 334 392 V 310 Q 334 298 346 298 Z" fill="${color}"/>
  <path d="M 346 458 H 638 Q 652 458 647 471 L 612 553 Q 608 564 596 564 H 346 Q 334 564 334 552 V 470 Q 334 458 346 458 Z" fill="${color}"/>
  <rect x="334" y="618" width="122" height="106" rx="12" fill="${color}"/>
</svg>
`;
}

const assetDirectory = new URL('../assets/', import.meta.url);
await mkdir(new URL('app-icons/', assetDirectory), { recursive: true });
const files = [{ path: 'brand/forza-icon.svg', data: renderSvg(icon) }];
const browser = await chromium.launch({ executablePath: process.env.LIFTLOG_BROWSER_EXECUTABLE });
try {
  const page = await browser.newPage();
  for (const asset of [...assets, ...alternateAssets]) {
    await page.setViewportSize({ width: asset.size, height: asset.size });
    await page.setContent(`<style>body { margin: 0; }</style>${renderSvg(asset)}`);
    files.push({
      path: `${asset.name}.png`,
      data: await page.screenshot({ omitBackground: asset.background === undefined }),
    });
  }
} finally {
  await browser.close();
}

await Promise.all(files.map(({ path, data }) => writeFile(new URL(path, assetDirectory), data)));

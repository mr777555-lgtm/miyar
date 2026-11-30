/**
 * مولّد أيقونات مِعْيار المحلي — بلا أصول خارجية أو خطوط مدفوعة.
 * الاستخدام: node scripts/generate-icons.mjs
 * ينتج: icon-192.png، icon-512.png، icon-maskable-512.png، favicon.ico
 */
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUT = resolve(ROOT, "public/icons");

const C = {
  ink: "#0f1b26",
  inkSoft: "#1b3043",
  paper: "#f8f4ea",
  brass: "#c89937",
  brassLight: "#e6c879",
  teal: "#3aa7a0",
};

/** شعار هندسي: ورقة فاتورة وميزان عدل ومسطرة قياس، كلها أشكال SVG أساسية. */
function artwork(maskable) {
  const scale = maskable ? 0.72 : 1;
  const bg = maskable
    ? `<rect width="512" height="512" fill="${C.ink}"/>`
    : `<rect width="512" height="512" rx="96" fill="${C.ink}"/>`;
  const ticks = Array.from({ length: 7 }, (_, i) =>
    `<path d="M138 ${172 + i * 34}h${i % 2 === 0 ? 22 : 14}" stroke="${C.brass}" stroke-width="6" stroke-linecap="round"/>`,
  ).join("");
  const lines = [352, 376, 400].map((y, i) =>
    `<rect x="176" y="${y}" width="${i === 2 ? 112 : 160}" height="8" rx="4" fill="${C.ink}" opacity="0.55"/>`,
  ).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  ${bg}
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <rect x="126" y="96" width="260" height="320" rx="16" fill="${C.paper}"/>
    <path d="M126 112a16 16 0 0 1 16-16h228a16 16 0 0 1 16 16v30H126Z" fill="${C.teal}"/>
    <rect x="158" y="126" width="196" height="10" rx="5" fill="${C.paper}" opacity="0.9"/>
    ${ticks}
    <path d="M256 168v178" stroke="${C.inkSoft}" stroke-width="14" stroke-linecap="round"/>
    <path d="M212 350h88" stroke="${C.inkSoft}" stroke-width="16" stroke-linecap="round"/>
    <path d="M172 216h168" stroke="${C.ink}" stroke-width="14" stroke-linecap="round"/>
    <path d="M176 220 154 272h76l-22-52Z" fill="${C.brass}"/>
    <path d="M336 220 358 272h-76l22-52Z" fill="${C.brassLight}"/>
    <circle cx="256" cy="216" r="16" fill="${C.ink}"/>
    <circle cx="256" cy="216" r="7" fill="${C.paper}"/>
    ${lines}
  </g>
</svg>`;
}

function ico(sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = 6 + sizes.length * 16;
  const entries = [];
  const images = [];
  for (const { size, png } of sizes) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size === 256 ? 0 : size, 0);
    entry.writeUInt8(size === 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    images.push(png);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images]);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const svg = Buffer.from(artwork(false));
  const mask = Buffer.from(artwork(true));
  await Promise.all([
    sharp(svg).resize(192, 192).png().toFile(resolve(OUT, "icon-192.png")),
    sharp(svg).resize(512, 512).png().toFile(resolve(OUT, "icon-512.png")),
    sharp(mask).resize(512, 512).png().toFile(resolve(OUT, "icon-maskable-512.png")),
  ]);
  const sizes = [];
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    sizes.push({ size, png: await sharp(svg).resize(size, size).png().toBuffer() });
  }
  await writeFile(resolve(OUT, "favicon.ico"), ico(sizes));
  console.log("✅ أيقونات مِعْيار المولّدة محلياً:", sizes.map((s) => s.size).join("/"));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import PDFDocument from 'pdfkit';
import { deflateSync } from 'node:zlib';

import type { DemoRandom } from './demoRandom';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;

  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;

  return c >>> 0;
});

const crc32 = (buffer: Buffer): number => {
  let crc = 0xffffffff;

  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);

  return (crc ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);

  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, crc]);
};

/**
 * Imagem sintetica de curativo (PNG RGB): fundo em tom de pele com uma area
 * avermelhada eliptica. Desenho abstrato, nao e foto de ninguem.
 */
export const woundImagePng = (random: DemoRandom): Buffer => {
  const width = 320;
  const height = 240;
  const centerX = random.int(120, 200);
  const centerY = random.int(90, 150);
  const radiusX = random.int(30, 60);
  const radiusY = random.int(18, 40);
  const base = [
    random.int(200, 230),
    random.int(160, 185),
    random.int(130, 150),
  ];
  const rows: Buffer[] = [];

  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);

    for (let x = 0; x < width; x += 1) {
      const distance =
        ((x - centerX) / radiusX) ** 2 + ((y - centerY) / radiusY) ** 2;
      const shade = Math.max(0, 1 - distance);
      const noise = (x * 7 + y * 13) % 9;

      row[1 + x * 3] = Math.min(255, base[0] - 10 * shade + noise);
      row[2 + x * 3] = Math.max(0, base[1] - 110 * shade + noise);
      row[3 + x * 3] = Math.max(0, base[2] - 100 * shade + noise);
    }

    rows.push(row);
  }

  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** PDF de uma pagina com titulo e linhas, gerado em memoria. */
export const simplePdf = (title: string, lines: string[]): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 56,
      info: { Title: title },
    });
    const parts: Buffer[] = [];

    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);

    doc.fontSize(16).text(title);
    doc.moveDown();
    doc.fontSize(11);

    for (const line of lines) doc.text(line);

    doc.moveDown(2);
    doc
      .fontSize(8)
      .fillColor('#666666')
      .text('Documento fictício gerado pela base de demonstração do VitaCare.');
    doc.end();
  });

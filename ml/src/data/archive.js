import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import AdmZip from 'adm-zip';

/**
 * Decompress Unix `compress` (.Z, LZW) data. A port of gzip's unlzw.c: codes are read LSB-first,
 * the width grows from 9 bits, and on a width change or CLEAR the reader skips to the end of the
 * current group of 8 codes.
 */
export function unlzw(input) {
  const buf = Buffer.from(input);
  if (buf.length < 3 || buf[0] !== 0x1f || buf[1] !== 0x9d) throw new Error('not a .Z (compress) file');
  const maxbits = buf[2] & 0x1f;
  const blockMode = (buf[2] & 0x80) !== 0;
  if (maxbits < 9 || maxbits > 16) throw new Error(`unsupported .Z width ${maxbits}`);
  const maxmaxcode = 1 << maxbits;
  const CLEAR = 256;
  const prefix = new Uint32Array(maxmaxcode);
  const suffix = new Uint8Array(maxmaxcode);
  for (let i = 0; i < 256; i++) suffix[i] = i;

  const out = [];
  const stack = new Uint8Array(maxmaxcode);
  let base = 3 * 8; // absolute bit position where the current group alignment starts
  let pos = 0; // bit position relative to base
  const total = buf.length * 8;
  let nBits = 9;
  let maxcode = (1 << nBits) - 1;
  let freeEnt = blockMode ? 257 : 256;
  let oldcode = -1;
  let finchar = 0;

  const align = () => {
    const g = nBits << 3;
    pos = pos - 1 + (g - ((pos - 1 + g) % g));
    base += pos;
    pos = 0;
  };
  const read = () => {
    let code = 0;
    const start = base + pos;
    for (let i = 0; i < nBits; i++) {
      const bit = start + i;
      code |= ((buf[bit >> 3] >> (bit & 7)) & 1) << i;
    }
    pos += nBits;
    return code;
  };

  while (base + pos + nBits <= total) {
    if (freeEnt > maxcode) {
      align();
      nBits += 1;
      maxcode = nBits === maxbits ? maxmaxcode : (1 << nBits) - 1;
      continue;
    }
    let code = read();
    if (oldcode === -1) {
      if (code >= 256) throw new Error('corrupt .Z data');
      finchar = oldcode = code;
      out.push(code);
      continue;
    }
    if (code === CLEAR && blockMode) {
      freeEnt = 256;
      align();
      nBits = 9;
      maxcode = (1 << nBits) - 1;
      continue;
    }
    const incode = code;
    let sp = 0;
    if (code >= freeEnt) {
      if (code > freeEnt) throw new Error('corrupt .Z data');
      stack[sp++] = finchar;
      code = oldcode;
    }
    while (code >= 256) {
      stack[sp++] = suffix[code];
      code = prefix[code];
    }
    finchar = suffix[code];
    stack[sp++] = finchar;
    while (sp > 0) out.push(stack[--sp]);
    if (freeEnt < maxmaxcode) {
      prefix[freeEnt] = oldcode;
      suffix[freeEnt] = finchar;
      freeEnt += 1;
    }
    oldcode = incode;
  }
  return Buffer.from(out);
}

/** Files inside a POSIX tar archive. */
function* tarEntries(buf) {
  let off = 0;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const str = (a, b) => header.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    const name = (str(345, 500) ? `${str(345, 500)}/` : '') + str(0, 100);
    const size = parseInt(str(124, 136).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    off += 512;
    if (type === '0' || type === '\0') yield { name, data: buf.subarray(off, off + size) };
    off += Math.ceil(size / 512) * 512;
  }
}

/**
 * Pull every `data-NN` file out of the UCI download, whatever it is wrapped in
 * (zip, nested zip, .tar, .tar.gz or .tar.Z). Returns how many files were written.
 */
export function extractUciArchive(path, outDir) {
  mkdirSync(outDir, { recursive: true });
  let count = 0;
  const visit = (name, data, depth = 0) => {
    if (depth > 5) return;
    const base = basename(name);
    if (/^data-\d+$/.test(base)) {
      writeFileSync(join(outDir, base), data);
      count += 1;
    } else if (/\.zip$/i.test(name) || (data[0] === 0x50 && data[1] === 0x4b)) {
      for (const e of new AdmZip(data).getEntries()) if (!e.isDirectory) visit(e.entryName, e.getData(), depth + 1);
    } else if (/\.Z$/.test(name)) {
      visit(name.slice(0, -2), unlzw(data), depth + 1);
    } else if (/\.(t?gz)$/i.test(name)) {
      visit(name.replace(/\.gz$/i, '').replace(/\.tgz$/i, '.tar'), gunzipSync(data), depth + 1);
    } else if (/\.tar$/i.test(name)) {
      for (const e of tarEntries(data)) visit(e.name, e.data, depth + 1);
    }
  };
  visit(path, readFileSync(path));
  return count;
}

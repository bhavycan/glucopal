// The US National Library of Medicine's pill image collection (C3PI), used only for the optional
// `npm run pill-check` sanity test of the pill recogniser. Node only.

const tag = (block, t) => (block.match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1];

/** images.xml of one PillProjectDisc → [{ ndc, name, file, type, size, cls }]. */
export function parseNlmXml(xml) {
  return [...xml.matchAll(/<Image>([\s\S]*?)<\/Image>/g)].map(([, b]) => {
    const file = b.match(/<File>[\s\S]*?<Name>([^<]*)<\/Name>[\s\S]*?<Type>([^<]*)<\/Type>[\s\S]*?<Size>(\d+)<\/Size>/) || [];
    return { ndc: tag(b, 'NDC9'), name: tag(b, 'GenericName'), file: file[1], type: file[2], size: Number(file[3]), cls: tag(b, 'Class') || null };
  }).filter((i) => i.ndc && i.file);
}

/**
 * Products with at least two JPEG photos under `maxBytes`, sorted by product code so the choice is
 * repeatable: the first `taught` products are taught to the recogniser, the next `unknown` play
 * "a pill you never taught it".
 */
export function choosePillCheckSet(images, { taught = 8, unknown = 8, maxBytes = 1_500_000 } = {}) {
  const byNdc = new Map();
  for (const i of images) {
    if (i.type !== 'JPG' || !(i.size <= maxBytes)) continue;
    if (!byNdc.has(i.ndc)) byNdc.set(i.ndc, { ndc: i.ndc, name: i.name, photos: [] });
    byNdc.get(i.ndc).photos.push(i);
  }
  const products = [...byNdc.values()]
    .filter((p) => p.photos.length >= 2)
    .sort((a, b) => (a.ndc < b.ndc ? -1 : 1))
    .map((p) => ({ ...p, photos: p.photos.sort((a, b) => (a.file < b.file ? -1 : 1)).slice(0, 2) }));
  return { taught: products.slice(0, taught), unknown: products.slice(taught, taught + unknown) };
}

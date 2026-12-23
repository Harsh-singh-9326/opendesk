// OOXML attributes are unordered. Read each relationship independently.
export function relationships(xml) {
  const byId = new Map();
  for (const [tag] of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = tag.match(/\bId="([^"]+)"/)?.[1];
    const target = tag.match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) byId.set(id, target);
  }
  return byId;
}

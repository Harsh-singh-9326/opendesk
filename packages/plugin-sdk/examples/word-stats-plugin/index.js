// Sample OpenDesk Plugin: Local Readability & Word Statistics (Zero Network Calls)

function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const cleaned = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = cleaned.match(/[aeiouy]{1,2}/g);
  return m ? m.length : 1;
}

export function createWordStatsPlugin(api) {
  return {
    activate() {
      api.registerCommand('analyze', (doc) => {
        const text = api.readDocumentText(doc).trim();
        const words = text ? text.split(/\s+/).filter(Boolean) : [];
        const sentences = text ? text.split(/[.!?]+/).filter(s => s.trim().length > 0) : [];
        const syllables = words.reduce((a, w) => a + countSyllables(w), 0);
        const wCount = words.length;
        const sCount = Math.max(1, sentences.length);
        const flesch = wCount === 0
          ? 100
          : Math.max(0, Math.min(100, Math.round(206.835 - 1.015 * (wCount / sCount) - 84.6 * (syllables / wCount))));
        return {
          words: wCount,
          characters: text.length,
          sentences: sentences.length,
          readingMinutes: Math.max(1, Math.ceil(wCount / 220)),
          fleschScore: flesch
        };
      });
    },
    deactivate() {}
  };
}

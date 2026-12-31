// Shows recognized words: final words in the normal colour, words that may still change in a muted one.
export function createTranscript(finalElement, partialElement) {
  let finalWords = [];
  let partialWords = [];

  const toText = (words) => words.map((word, i) => (i > 0 && !word.join ? " " : "") + word.text).join("");

  function render() {
    const needsSpace = finalWords.length > 0 && partialWords.length > 0 && !partialWords[0].join;
    finalElement.textContent = toText(finalWords);
    partialElement.textContent = (needsSpace ? " " : "") + toText(partialWords);
  }

  return {
    clear() {
      finalWords = [];
      partialWords = [];
      render();
    },

    apply(events) {
      for (const event of events) {
        if (event.type === "commit") {
          finalWords.push(...event.words);
          partialWords = [];
        } else if (event.type === "replace") {
          finalWords = event.words;
          partialWords = [];
        } else if (event.type === "partial") {
          partialWords = [...event.open, ...event.tail];
        }
      }
      render();
    },

    getText: () => finalElement.textContent + partialElement.textContent,
  };
}

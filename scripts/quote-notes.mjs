const apiko = {
  short: "32K max output / request",
  detail: "The paid API caps output at 32K tokens per request. The listed rate applies through 272K input tokens per request.",
};
const zurelay = {
  short: "$10 minimum top-up",
  detail: "Usage is deducted from a prepaid balance with a $10 minimum top-up. Higher rates apply above 272K input tokens per request.",
};

const notes = new Map([
  ["https://apiko.app/models/gpt-6.2-sol", apiko],
  ["https://apiko.app/models/gpt-6.2-astra", apiko],
  ["https://zurelay.com/models/gpt-6.2-sol", { ...zurelay, source: "https://zurelay.com/zh/models/gpt-6.2-sol" }],
  ["https://zurelay.com/models/gpt-6.2-astra", { ...zurelay, source: "https://zurelay.com/zh/models/gpt-6.2-astra" }],
]);

export function quoteNote(source) {
  const note = notes.get(source);
  return note ? { ...note, source: note.source ?? source, checkedOn: "2026-12-11" } : undefined;
}

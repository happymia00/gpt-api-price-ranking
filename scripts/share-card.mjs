import { createCanvas } from "@napi-rs/canvas";

export const cardWidth = 1200;
export const cardHeight = 600;

const page = "#121315";
const surface = "#1b1d20";
const raised = "#232527";
const ink = "#deded6";
const muted = "#a3a69e";
const line = "#363936";



export function renderShareCard({ model, leaders, ofox, workload, checkDate, tieNote, money }) {
  const deep = model.startsWith("DeepSeek");
  const accent = deep ? "#8bb5ff" : "#a8b86a";
  const tint = deep ? "#172c48" : "#252a20";
  const canvas = createCanvas(cardWidth, cardHeight);
  const ctx = canvas.getContext("2d");
  const left = 56;
  const right = cardWidth - left;
  ctx.textBaseline = "middle";

  function text(value, x, y, { size, weight = 400, color = ink, align = "left", maxWidth = right - left }) {
    ctx.font = `${weight} ${size}px sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y, maxWidth);
  }

  function box(x, y, width, height, fill, border, radius = 13) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (border) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = border;
      ctx.stroke();
    }
  }

  ctx.fillStyle = deep ? "#101c30" : page;
  ctx.fillRect(0, 0, cardWidth, cardHeight);
  ctx.fillStyle = accent;
  ctx.fillRect(left, 28, 60, 3);
  text(deep ? "DeepSeek API pricing" : "GPT API price ranking", left, 58, { size: 31, weight: 700 });
  text(`Checked ${checkDate}`, right, 58, { size: 28, color: muted, align: "right" });
  text(model, left, 120, { size: deep ? 52 : 62, weight: 800 });
  text(workload, left, 177, { size: 31, color: muted });

  leaders.forEach((row, index) => {
    const y = 211 + index * 84;
    const first = row.rank === 1;
    box(left, y, right - left, 74, first ? tint : surface, first ? accent : line);
    box(left + 14, y + 12, 70, 50, first ? accent : raised, null, 8);
    text(`#${row.rank}`, left + 49, y + 37, { size: 31, weight: 750, color: first ? page : ink, align: "center" });
    text(row.provider, left + 103, y + (row.note ? 26 : 37), { size: 40, weight: 700, maxWidth: 660 });
    if (row.note) {
      text(row.note.short, left + 103, y + 58, { size: 25, color: muted, maxWidth: 660 });
    }
    text(money(row.value), right - 20, y + 37, { size: 43, weight: 800, color: first ? accent : ink, align: "right", maxWidth: 260 });
  });

  if (ofox) {
    box(left, 477, right - left, 62, surface, line);
    text("Ofox quote", left + 20, 508, { size: 32, weight: 750 });
    text(`Rank #${ofox.rank}`, left + 231, 508, { size: 28, color: muted });
    text(money(ofox.value), right - 20, 508, { size: 36, weight: 800, align: "right", maxWidth: 260 });
  }

  if (tieNote) {
    text(tieNote, left, ofox ? 566 : 499, { size: 27, color: muted });
  }

  return canvas.encodeSync("png");
}

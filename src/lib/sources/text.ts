/** Helpers to turn search result titles into clean names. */

const SUFFIXES = [
  /\s*[•·|]\s*instagram photos and videos.*$/i,
  /\s*on instagram.*$/i,
  /\s*[|\-–]\s*linkedin.*$/i,
  /\s*[|\-–]\s*facebook.*$/i,
  /\s*\/\s*x\s*$/i,
  /\s*on x\s*:?.*$/i,
  /\s*\/\s*twitter\s*$/i,
  /\s*on twitter.*$/i,
  /\s*[|\-–]\s*home\s*$/i,
];

export function cleanTitle(title: string, extraSeparators = true) {
  let t = title.replace(/\s+/g, " ").trim();
  for (const re of SUFFIXES) t = t.replace(re, "");
  t = t.replace(/\s*\(@[\w.]+\)\s*/g, " ").replace(/\s*@[\w.]+\s*$/, "").trim();
  if (extraSeparators) {
    const parts = t.split(/\s+[|•·–—]\s+|\s+-\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) t = parts[0];
  }
  return t.replace(/[\s,:;.]+$/, "").slice(0, 150);
}

const LISTICLE = /^(top|best|the best|the top|\d+\+?\s+(best|top|great|leading))\b|\b(list of|guide to|how to|near me|vs\.?|review of|reviews)\b|\b(\d+\s+best)\b/i;

export function looksLikeListicle(title: string) {
  return LISTICLE.test(title);
}

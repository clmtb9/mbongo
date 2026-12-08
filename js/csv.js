/**
 * Parseur CSV bancaire français (détection auto encodage UTF-8 / UTF-16 / Windows-1252,
 * séparateur ; / , / tab, dates FR/ISO, montants signés ou Débit/Crédit).
 */

export function decodeBytes(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer).replace(/^\uFEFF/, "");
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer).replace(/^\uFEFF/, "");
  }
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  if (utf8.includes("\uFFFD")) {
    return new TextDecoder("windows-1252").decode(buffer).replace(/^\uFEFF/, "");
  }
  return utf8.replace(/^\uFEFF/, "");
}

export function detectSeparator(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 40);
  const candidates = [";", ",", "\t"];
  let bestSep = ";";
  let bestScore = -1;
  for (const sep of candidates) {
    const counts = lines.map((l) => l.split(sep).length).filter((c) => c >= 3);
    if (!counts.length) continue;
    const score = counts.length * 10 + counts.reduce((a, b) => a + b, 0) / counts.length;
    if (score > bestScore) {
      bestScore = score;
      bestSep = sep;
    }
  }
  return bestSep;
}

function splitCSVLine(line, sep) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function foldText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function parseDate(val) {
  const s = String(val || "").trim();
  if (!s) return null;
  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let [, d, mo, y] = m;
    if (y.length === 2) y = "20" + y;
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    const dt = new Date(iso + "T00:00:00");
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  // YYYY-MM-DD
  m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/);
  if (m) {
    const [, y, mo, d] = m;
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    const dt = new Date(iso + "T00:00:00");
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  return null;
}

export function parseAmount(val) {
  if (val == null) return null;
  let s = String(val).replace(/[€$£\s\u00A0\u202F]/g, "").trim();
  if (!s || s === "-" || s === "—") return null;
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function guessColumns(headers) {
  const folded = headers.map((h) => foldText(h));
  const findIdx = (patterns, excludeDate = false) =>
    folded.findIndex((h) => (!excludeDate || !h.includes("date")) && patterns.some((p) => h.includes(p)));

  const dateIdx = findIdx(["date op", "date compta", "date", "jour", "started"]);
  const labelIdx = findIdx(
    ["libelle", "label", "description", "intitule", "tiers", "motif", "operation", "detail", "nom", "merchant"],
    true
  );
  const amountIdx = findIdx(["montant", "amount", "somme"], true);
  const debitIdx = findIdx(["debit", "sortie"], true);
  const creditIdx = findIdx(["credit", "entree"], true);
  const bankCatIdx = findIdx(["categorie", "category", "sous-categorie", "rubrique"]);
  const refIdx = findIdx(["reference", "ref", "identifiant", "id op"]);

  return {
    dateIdx: dateIdx >= 0 ? dateIdx : 0,
    labelIdx: labelIdx >= 0 ? labelIdx : Math.min(1, headers.length - 1),
    amountIdx: amountIdx >= 0 ? amountIdx : -1,
    debitIdx,
    creditIdx,
    bankCatIdx,
    refIdx,
    split: amountIdx < 0 && (debitIdx >= 0 || creditIdx >= 0),
  };
}

export function inspectCSV(buffer) {
  const text = decodeBytes(buffer);
  const sep = detectSeparator(text);
  const rawLines = text.split(/\r?\n/).filter((l) => l.trim());
  let headerLineIdx = 0;
  for (let i = 0; i < Math.min(35, rawLines.length - 1); i++) {
    const cols = splitCSVLine(rawLines[i], sep);
    if (cols.length < 3) continue;
    const matches = cols.filter((c) => /date|libell|montant|debit|credit|amount|label|description|operation/i.test(foldText(c)));
    if (matches.length >= 2) {
      headerLineIdx = i;
      break;
    }
  }
  const headers = rawLines[headerLineIdx] ? splitCSVLine(rawLines[headerLineIdx], sep) : [];
  return { text, sep, rawLines, headerLineIdx, headers, guess: guessColumns(headers) };
}

export function parseBankCSV(buffer, fileName, manualGuess = null) {
  const { sep, rawLines, headerLineIdx, headers, guess: autoGuess } = inspectCSV(buffer);
  if (rawLines.length < 2 || headers.length < 2) {
    throw new Error(`Le fichier « ${fileName} » semble vide ou mal formaté.`);
  }

  const guess = manualGuess || autoGuess;
  const rows = [];
  let invalid = 0;

  for (let i = headerLineIdx + 1; i < rawLines.length; i++) {
    const cols = splitCSVLine(rawLines[i], sep);
    if (cols.length < 2) continue;
    const date = parseDate(cols[guess.dateIdx]);
    const label = (cols[guess.labelIdx] || "").trim();
    if (!date || !label) {
      invalid++;
      continue;
    }

    let amount = null;
    if (!guess.split && guess.amountIdx >= 0) {
      amount = parseAmount(cols[guess.amountIdx]);
    } else {
      const deb = guess.debitIdx >= 0 ? parseAmount(cols[guess.debitIdx]) : null;
      const cred = guess.creditIdx >= 0 ? parseAmount(cols[guess.creditIdx]) : null;
      if (deb !== null && deb !== 0) {
        amount = -Math.abs(deb);
      } else if (cred !== null && cred !== 0) {
        amount = Math.abs(cred);
      }
    }

    if (amount === null || amount === 0) {
      invalid++;
      continue;
    }

    const bankCat = guess.bankCatIdx >= 0 ? (cols[guess.bankCatIdx] || "").trim() : "";
    const ref = guess.refIdx >= 0 ? (cols[guess.refIdx] || "").trim() : "";

    rows.push({ date, label, amount, bankCat, ref });
  }

  if (rows.length === 0) {
    const err = new Error(`Aucune opération valide détectée dans « ${fileName} ».`);
    err.needsMapping = true;
    err.headers = headers;
    err.guess = autoGuess;
    throw err;
  }

  return { rows, invalid, headers };
}

export async function hashBuffer(buffer) {
  const digest = await crypto.subtle.digest("SHA-1", buffer);
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

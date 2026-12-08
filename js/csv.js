/**
 * Parseur CSV bancaire français (détection auto encodage UTF-8 / Windows-1252,
 * séparateur ; / , / tab, dates FR/ISO, montants signés ou Débit/Crédit).
 */

export function decodeBytes(buffer) {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  // Si des caractères de remplacement apparaissent, on bascule en Windows-1252
  if (utf8.includes("\uFFFD")) {
    return new TextDecoder("windows-1252").decode(buffer);
  }
  return utf8.replace(/^\uFEFF/, "");
}

export function detectSeparator(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  const candidates = [";", ",", "\t"];
  let bestSep = ";";
  let bestScore = -1;
  for (const sep of candidates) {
    const counts = lines.map((l) => l.split(sep).length);
    const avg = counts.reduce((a, b) => a + b, 0) / Math.max(1, counts.length);
    if (avg >= 3 && avg > bestScore) {
      bestScore = avg;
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
  // DD/MM/YYYY or DD-MM-YYYY
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) {
    let [, d, mo, y] = m;
    if (y.length === 2) y = "20" + y;
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    const dt = new Date(iso + "T00:00:00");
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  // YYYY-MM-DD
  m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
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
  let s = String(val).replace(/[€$\s\u00A0\u202F]/g, "").trim();
  if (!s || s === "-" || s === "—") return null;
  // Format français "1.234,56" -> "1234.56"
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

function guessColumns(headers) {
  const folded = headers.map((h) => foldText(h));
  const findIdx = (patterns) =>
    folded.findIndex((h) => patterns.some((p) => h.includes(p)));

  const dateIdx = findIdx(["date op", "date compta", "date", "jour"]);
  const labelIdx = findIdx(["libelle", "label", "description", "intitule", "tiers", "motif"]);
  const amountIdx = findIdx(["montant", "amount", "valeur", "somme"]);
  const debitIdx = findIdx(["debit", "sortie"]);
  const creditIdx = findIdx(["credit", "entree"]);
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

export function parseBankCSV(buffer, fileName) {
  const text = decodeBytes(buffer);
  const sep = detectSeparator(text);
  const rawLines = text.split(/\r?\n/).filter((l) => l.trim());
  if (rawLines.length < 2) {
    throw new Error(`Le fichier « ${fileName} » semble vide.`);
  }

  // Sauter d'éventuelles lignes d'en-tête bancaire avant la ligne de colonnes
  let headerLineIdx = 0;
  for (let i = 0; i < Math.min(10, rawLines.length - 1); i++) {
    const cols = splitCSVLine(rawLines[i], sep);
    if (cols.length >= 3 && cols.some((c) => /date|libell|montant|debit|credit/i.test(foldText(c)))) {
      headerLineIdx = i;
      break;
    }
  }

  const headers = splitCSVLine(rawLines[headerLineIdx], sep);
  const guess = guessColumns(headers);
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
      } else if (deb === 0 || cred === 0) {
        amount = 0;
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
    throw new Error(`Aucune opération valide détectée dans « ${fileName} ».`);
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

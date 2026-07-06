import * as XLSX from 'xlsx';
import fs from 'fs';

/* ----------------------------- Types ---------------------------------- */

export interface ParsedLine {
  sheetName: string;
  codeItem: string;
  description: string;
  unit: string;
  color: string;
  colorCode: string;
  qty: number;
  unitPrice: number;
  totalPrice: number;
  currency: string;
  comment: string;
  supplierName: string;
  supplierCode: string;
  aCommanderFF: string;
  supplierEmail?: string;
  supplierPhone?: string;
  supplierAddress?: string;
  supplierCountry?: string;
  supplierContact?: string;
  extra?: Record<string, any>;
}

export interface PurchaseOrderPreview {
  supplierName: string;
  supplierCode: string;
  sheetName: string;
  lines: ParsedLine[];
  total: number;
  currency?: string;
  previewId?: string;
  supplier_info?: {
    email?: string;
    phone?: string;
    address?: string;
    country?: string;
    contact?: string;
  };
}

/* -------------------------- Utilities -------------------------------- */

function toNumber(val: any): number {
  if (val === undefined || val === null) return 0;
  if (typeof val === 'number') return val;
  const s = String(val).replace(/\s/g, '').replace(',', '.').trim();
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

export function normalizeCurrency(value: any, fallback = process.env.DEFAULT_CURRENCY || 'EUR'): string {
  if (value === undefined || value === null || value === '') return fallback.toUpperCase();

  const raw = String(value).trim();
  const upper = raw.toUpperCase();

  const symbolMap: Record<string, string> = {
    '€': 'EUR',
    '$': 'USD',
    '£': 'GBP',
    '¥': 'JPY',
    '￥': 'JPY',
    '₣': 'CHF',
    '₩': 'KRW',
    '₹': 'INR',
    '₽': 'RUB',
    'AR': 'MGA',
    'ARIARY': 'MGA',
    'MGA': 'MGA',
  };

  for (const [symbol, code] of Object.entries(symbolMap)) {
    if (raw.includes(symbol) || upper.includes(symbol)) return code;
  }

  const known = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'MGA', 'CNY', 'CAD', 'AUD', 'ZAR', 'INR'];
  for (const code of known) {
    if (upper.includes(code)) return code;
  }

  const alpha = upper.replace(/[^A-Z]/g, '');
  if (alpha.length >= 3) return alpha.substring(0, 3);

  return fallback.toUpperCase();
}

function extractCurrency(val: any): string {
  return normalizeCurrency(val);
}

function normalizeKey(k: string): string {
  return String(k || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function sanitizeSheetName(name: string): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_\-]/gi, '')
    .substring(0, 50);
}

/* Génération de code fournisseur simple et stable */
export function generateSupplierCode(name: string): string {
  if (!name) return 'UNK';
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();

  // Keep consonants first
  const consonants = normalized.replace(/[AEIOUY0-9\s]/g, '');
  let code = consonants.substring(0, 3);
  if (code.length < 3) {
    // fallback: take first letters of words
    const words = normalized.split(/\s+/).filter(Boolean);
    code = words.map(w => w[0]).join('').substring(0, 3);
  }
  code = (code || normalized.replace(/[^A-Z0-9]/g, '').substring(0, 3)).padEnd(3, 'X');
  return code;
}

/* -------------------------- Header mapping ---------------------------- */

const mappingSynonyms: Record<string, string[]> = {
  fournisseur: ['FOURNISSEUR', 'SUPPLIER', 'NOM FOURNISSEUR', 'VENDOR'],
  code_item: ['CODE ITEM', 'CODE', 'REF', 'CODE AGIR', 'ITEM CODE', 'REFERENCE'],
  description: ['DESCRIPTION', 'LIBELLE ITEM', 'DESIGNATION', 'LIBELLE'],
  unit: ['U', 'UNITE', 'UNIT', 'CONDITIONNEMENT', 'COND'],
  color: ['COLORIS', 'COULEUR', 'COLOR'],
  colorCode: ['CODE COLORIS', 'CODE COULEUR', 'COLOR CODE'],
  a_commander: ['A COMMANDER FF', 'ACHAT FF', 'A COMMANDER', 'ACHAT', 'QTY TO ORDER'],
  prix: ['PRIX', 'PU', 'PRIX/RLX1000PCS', 'PU/UNIT', 'PRICE'],
  currency: ['DEVISE', 'CURRENCY', 'MONNAIE', 'CURR', 'DEVISES', 'CURRENCY CODE', 'CODE DEVISE', 'MONNAIE ACHAT'],
  comment: ['COMMENTAIRE FF', 'COMMENTAIRE', 'COMMENT', 'REMARQUE'],
  // Infos Fournisseur
  mail: ['MAIL 1', 'MAIL', 'EMAIL', 'E-MAIL', 'COURRIEL', 'CONTACT MAIL'],
  phone: ['TELEPHONE', 'PHONE', 'TEL'],
  address: ['ADRESSE', 'ADDRESS', 'RUE', 'ADRESSE 1', 'STREET'],
  country: ['PAYS', 'COUNTRY'],
  contact: ['CONTACT', 'ATTENTION', 'A L ATTENTION DE', 'CONTACT NAME']
};

// Mots-clés à exclure pour éviter les faux positifs (ex: "REF FOURNISSEUR" ne doit pas être pris pour "FOURNISSEUR")
const mappingExclusions: Record<string, string[]> = {
  fournisseur: ['REF', 'CODE', 'ART', 'ITEM', 'CONDITIONNEMENT', 'QTE', 'QUANTITE', 'PRIX', 'COLORIS', 'COULEUR', 'MAIL', 'TEL', 'ADRESSE'],
  unit: ['PRIX', 'TOTAL'],
  address: ['MAIL', 'EMAIL']
};

function buildHeaderMap(rowObj: Record<string, any>): Record<string, string> {
  const headerMap: Record<string, string> = {};
  const keys = Object.keys(rowObj);
  const normalizedKeys = keys.map(k => ({ raw: k, norm: normalizeKey(k) }));

  for (const [field, synonyms] of Object.entries(mappingSynonyms)) {
    const exclusions = mappingExclusions[field] || [];
    
    // 1. Chercher correspondance exacte d'abord
    let found = normalizedKeys.find(h => synonyms.includes(h.norm));

    // 2. Si pas trouvé, chercher inclusion (ex: "ADRESSE FOURNISSEUR" contient "ADRESSE")
    // MAIS vérifier les exclusions
    if (!found) {
      found = normalizedKeys.find(h => {
        // Si l'en-tête contient un mot exclu, on l'ignore
        if (exclusions.some(ex => h.norm.includes(ex))) return false;
        
        return synonyms.some(syn => {
          const synNorm = normalizeKey(syn);
          return h.norm.includes(synNorm) || synNorm.includes(h.norm);
        });
      });
    }

    if (found) {
      headerMap[field] = found.raw;
    }
  }
  return headerMap;
}

/**
 * Scanne les premières lignes pour trouver la vraie ligne d'en-tête
 */
function findHeaderRowIndex(data: any[][]): number {
  const synonyms = Object.values(mappingSynonyms).flat().map(s => normalizeKey(s));
  let bestRow = 0;
  let maxMatches = 0;

  // Scanner les 30 premières lignes max (certaines feuilles ont des en-têtes tardifs)
  const limit = Math.min(data.length, 30);
  for (let i = 0; i < limit; i++) {
    const row = data[i];
    if (!Array.isArray(row)) continue;

    const matches = row.filter(cell => {
      if (cell === undefined || cell === null) return false;
      const cellStr = normalizeKey(String(cell));
      // Vérifier si c'est un en-tête connu, mais pas trop court (évite "M", "P" qui matcheraient par erreur)
      if (cellStr.length < 2) return false;
      return synonyms.includes(cellStr) || synonyms.some(syn => cellStr.includes(syn));
    }).length;

    if (matches > maxMatches) {
      maxMatches = matches;
      bestRow = i;
    }
  }
  return bestRow;
}

function isLeftOverSheet(sheetName: string): boolean {
  if (!sheetName) return false;
  const s = sheetName.trim().toUpperCase();
  if (s.includes('LEFT') && s.includes('OVER')) return true;
  if (s === 'LEFT' || s === 'LEFTOVER' || s === 'LEFT_OVER') return true;
  return false;
}

/* -------------------------- Main parser -------------------------------- */

export async function parseExcel(filePath: string): Promise<ParsedLine[]> {
  if (!fs.existsSync(filePath)) throw new Error(`File not found: ${filePath}`);
  
  const buffer = fs.readFileSync(filePath);
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const allLines: ParsedLine[] = [];
  let aCommanderHeaderFound = false;

  for (const sheetName of workbook.SheetNames) {
    if (isLeftOverSheet(sheetName)) continue;

    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;

    // 1. Lire sous forme de tableau simple pour localiser les en-têtes
    const rawData = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '' });
    if (!rawData || rawData.length === 0) continue;

    // 2. Identifier l'index de la vraie ligne d'en-tête
    const headerIdx = findHeaderRowIndex(rawData);

    // 3. Mapper manuellement à partir de rawData pour garantir les bons en-têtes
    const headerRow = rawData[headerIdx] || [];
    const rows: Record<string, any>[] = [];
    for (let i = headerIdx + 1; i < rawData.length; i++) {
      const rowObj: Record<string, any> = {};
      const rowArr = rawData[i];
      if (!rowArr || rowArr.length === 0) continue;
      
      let hasData = false;
      for (let c = 0; c < headerRow.length; c++) {
        const h = headerRow[c];
        if (h && typeof h === 'string') {
          rowObj[h] = rowArr[c] !== undefined ? rowArr[c] : '';
          if (rowArr[c] !== undefined && rowArr[c] !== '') hasData = true;
        }
      }
      // N'ajouter que si la ligne contient au moins une donnée
      if (hasData) {
        rows.push(rowObj);
      }
    }
    
    if (!rows || rows.length === 0) continue;

    const headerMap = buildHeaderMap(rows[0] || {});
    console.log("Sheet:", sheetName, "Header keys:", Object.keys(rows[0] || {}), "Map:", headerMap);
    if (headerMap['a_commander']) {
      aCommanderHeaderFound = true;
    }
    const knownNorms = Object.values(mappingSynonyms).flat().map(s => normalizeKey(s));

    for (const rawRow of rows) {
      const row: Record<string, any> = {};
      for (const k of Object.keys(rawRow)) {
        row[normalizeKey(k)] = rawRow[k];
      }

      // Detection "A COMMANDER"
      const aCommanderKey = headerMap['a_commander'] ? normalizeKey(headerMap['a_commander']) : null;
      const aCommanderVal =
        (aCommanderKey && row[aCommanderKey] !== undefined ? row[aCommanderKey] : undefined) ||
        row[normalizeKey('ACHAT FF')] ||
        row[normalizeKey('A COMMANDER FF')] ||
        row[normalizeKey('A COMMANDER')] ||
        row[normalizeKey('ACHAT')];

      // Ignorer si la quantité est vide ou à 0
      const qty = toNumber(aCommanderVal);
      if (qty <= 0) continue;

      const getField = (fieldName: string) => {
        const mapped = headerMap[fieldName];
        if (mapped && row[normalizeKey(mapped)] !== undefined) return row[normalizeKey(mapped)];
        return '';
      };

      // Extraction fournisseur
      const supplierNameRaw = getField('fournisseur') || row[normalizeKey('FOURNISSEUR')] || '';
      const supplierName = String(supplierNameRaw || '').trim();
      
      // Sécurité : ignorer si le nom du fournisseur ressemble à une unité ou est vide
      if (!supplierName || supplierName.toUpperCase() === 'INCONNU' || supplierName.length < 2) continue;
      // Si le fournisseur est "PCS" ou "M", c'est une erreur de mapping
      if (['PCS', 'M', 'KG', 'L'].includes(supplierName.toUpperCase())) continue;

      const supplierCode = generateSupplierCode(supplierName);

      const unitPriceRaw = getField('prix');
      const unitPrice = toNumber(unitPriceRaw);
      const totalPrice = qty * unitPrice;
      
      // Détection de la devise : colonne dédiée prioritaire, sinon prix unitaire, sinon devise par défaut.
      // Exemple accepté : EUR, €, USD, $, GBP, CHF, MGA, Ariary...
      const currency = normalizeCurrency(getField('currency') || unitPriceRaw);

      const parsed: ParsedLine = {
        sheetName: sanitizeSheetName(sheetName),
        codeItem: String(getField('code_item') || '').trim(),
        description: String(getField('description') || '').trim(),
        unit: String(getField('unit') || '').trim(),
        color: String(getField('color') || '').trim(),
        colorCode: String(getField('colorCode') || '').trim(),
        qty,
        unitPrice,
        totalPrice,
        currency,
        comment: String(getField('comment') || '').trim(),
        supplierName,
        supplierCode,
        aCommanderFF: String(aCommanderVal),
        supplierEmail: String(getField('mail') || ''),
        supplierPhone: String(getField('phone') || ''),
        supplierAddress: String(getField('address') || ''),
        supplierCountry: String(getField('country') || ''),
        supplierContact: String(getField('contact') || ''),
        extra: {}
      };

      // Collecter les colonnes inconnues
      for (const rawKey of Object.keys(rawRow)) {
        const norm = normalizeKey(rawKey);
        if (!knownNorms.includes(norm)) {
          parsed.extra![rawKey] = rawRow[rawKey];
        }
      }

      allLines.push(parsed);
    }
  }

  if (!aCommanderHeaderFound) {
    throw new Error("Le fichier Excel importé ne contient pas de colonne nommée 'A COMMANDER FF' ou alias. Vérifiez les en-têtes.");
  }

  return allLines;
}

/* ---------------------- Grouping and PO preview ------------------------ */

export function groupBySupplierAndSheet(lines: ParsedLine[]): PurchaseOrderPreview[] {
  const map = new Map<string, PurchaseOrderPreview>();

  for (const line of lines) {
    const key = `${line.supplierCode}||${line.sheetName}`;
    if (!map.has(key)) {
      map.set(key, {
        supplierName: line.supplierName,
        supplierCode: line.supplierCode,
        sheetName: line.sheetName,
        lines: [],
        total: 0,
        currency: undefined,
        previewId: `${line.supplierCode}-${line.sheetName}-${Date.now()}`,
        supplier_info: {
          email: line.supplierEmail,
          phone: line.supplierPhone,
          address: line.supplierAddress,
          country: line.supplierCountry,
          contact: line.supplierContact
        }
      });
    }
    const po = map.get(key)!;
    po.lines.push(line);
    po.total += line.totalPrice;
  }

  return Array.from(map.values());
}

/* -------------------- Sequence manager ---------------- */

export class SequenceManager {
  private store: Map<string, number> = new Map();

  reserveNext(supplierCode: string, year: number): number {
    const key = `${supplierCode}::${year}`;
    const last = this.store.get(key) || 0;
    const next = last + 1;
    this.store.set(key, next);
    return next;
  }

  getLast(supplierCode: string, year: number): number {
    return this.store.get(`${supplierCode}::${year}`) || 0;
  }

  reset() {
    this.store.clear();
  }
}

export default {
  parseExcel,
  groupBySupplierAndSheet,
  generateSupplierCode,
  SequenceManager
};

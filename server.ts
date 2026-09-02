import express, { Request, Response } from 'express';
import 'dotenv/config';
import multer from 'multer';
import cors from 'cors';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';
import { format, getWeek } from 'date-fns';
import {
  sequelize,
  Supplier,
  PurchaseOrder,
  Article,
  POSequence,
  AuditLog,
  ImportJob,
  Currency
} from './src/models';
import { parseExcel, generateSupplierCode, normalizeCurrency } from './src/services/parser';
import { generatePDF, PDFData } from './src/services/pdfGenerator';

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";

// --- Middlewares ---
app.use(cors());
app.use(express.json());

// --- Initialisation des répertoires ---
const BASE_UPLOADS_DIR = path.join(process.cwd(), 'uploads');
const BASE_OUTPUT_DIR = path.join(process.cwd(), 'output');

[BASE_UPLOADS_DIR, BASE_OUTPUT_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// --- Configuration Multer ---
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, BASE_UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // Limite 10MB
});

// --- Helpers ---
const sendError = (res: Response, error: any) => {
  console.error("❌ API Error:", error);
  res.status(500).json({ error: error.message || "Internal Server Error" });
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  CHF: 'CHF',
  JPY: '¥',
  MGA: 'Ar',
  CNY: '¥',
  CAD: 'C$',
  AUD: 'A$',
};

const normalizeCurrencyCode = (value: any): string => normalizeCurrency(value, process.env.DEFAULT_CURRENCY || 'EUR');

const currencySymbol = (currency: string): string => CURRENCY_SYMBOLS[normalizeCurrencyCode(currency)] || normalizeCurrencyCode(currency);

const formatAmount = (amount: any, currency: string): string => {
  const code = normalizeCurrencyCode(currency);
  const value = Number(amount || 0);
  const decimals = ['JPY', 'MGA'].includes(code) ? 0 : 2;
  return `${value.toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${currencySymbol(code)}`;
};

const ensureCurrency = async (currency: string, transaction?: any) => {
  const code = normalizeCurrencyCode(currency);
  const defaults = {
    symbol: currencySymbol(code),
    name: code,
    is_active: true,
    is_default: code === (process.env.DEFAULT_CURRENCY || 'EUR').toUpperCase(),
  };

  const [record] = await Currency.findOrCreate({
    where: { code },
    defaults,
    transaction,
  });

  if (!record.symbol) {
    await record.update({ symbol: currencySymbol(code), is_active: true }, { transaction });
  }

  return record;
};

const currenciesFromArticles = (articles: any[]): string[] => Array.from(
  new Set((articles || []).map((a: any) => normalizeCurrencyCode(a.currency)).filter(Boolean))
);

const resolveGroupCurrency = (body: any): string => {
  if (body.currency) return normalizeCurrencyCode(body.currency);
  const currencies = currenciesFromArticles(body.articles || []);
  return currencies[0] || normalizeCurrencyCode(null);
};

// --- API Routes ---

app.get('/api/v1/currencies', async (_req, res) => {
  try {
    const currencies = await Currency.findAll({
      where: { is_active: true },
      order: [['code', 'ASC']],
    });
    res.json(currencies);
  } catch (error) { sendError(res, error); }
});

app.post('/api/v1/currencies', async (req, res) => {
  try {
    const code = normalizeCurrencyCode(req.body.code);
    const currency = await ensureCurrency(code);
    await currency.update({
      symbol: req.body.symbol || currency.symbol || currencySymbol(code),
      name: req.body.name || currency.name || code,
      is_active: req.body.is_active ?? true,
    });
    res.json(currency);
  } catch (error) { sendError(res, error); }
});

app.patch('/api/v1/currencies/:id', async (req, res) => {
  try {
    const currency = await Currency.findByPk(req.params.id);
    if (!currency) return res.status(404).json({ error: 'Devise introuvable' });
    await currency.update({
      symbol: req.body.symbol ?? currency.symbol,
      name: req.body.name ?? currency.name,
      is_active: req.body.is_active ?? currency.is_active,
      is_default: req.body.is_default ?? currency.is_default,
    });
    res.json(currency);
  } catch (error) { sendError(res, error); }
});

/**
 * 1. Import et Analyse du fichier Excel
 */
app.post('/api/v1/po/import', upload.single('file'), async (req: Request, res: Response) => {
  if (!req.file) return res.status(400).json({ error: 'Fichier manquant' });

  let job: any = null;
  try {
    job = await ImportJob.create({
      filename: req.file.originalname,
      status: 'processing'
    });

    const lines = await parseExcel(req.file.path);

    // Groupage optimisé par Supplier + Sheet
    const grouped = lines.reduce((acc: any, line) => {
      const key = `${line.supplierName}||${line.sheetName}`;
      if (!acc[key]) {
        acc[key] = {
          supplierName: line.supplierName,
          sheetName: line.sheetName,
          supplier_info: {
            email: line.supplierEmail,
            phone: line.supplierPhone,
            address: line.supplierAddress,
            country: line.supplierCountry,
            contact: line.supplierContact,
          },
          currency: normalizeCurrencyCode(line.currency),
          currencies: [],
          has_mixed_currencies: false,
          articles: []
        };
      }
      acc[key].articles.push(line);
      acc[key].currencies = currenciesFromArticles(acc[key].articles);
      acc[key].currency = acc[key].currency || acc[key].currencies[0] || normalizeCurrencyCode(null);
      acc[key].has_mixed_currencies = acc[key].currencies.length > 1;
      return acc;
    }, {});

    for (const currency of Array.from(new Set(lines.map(line => normalizeCurrencyCode(line.currency))))) {
      await ensureCurrency(currency);
    }

    await job.update({
      status: 'completed',
      preview_data: JSON.stringify(grouped)
    });

    await AuditLog.create({ action: 'IMPORT', details: `Importé: ${req.file.originalname} (${lines.length} lignes)` });

    // Nettoyage : suppression du fichier uploadé après lecture
    fs.unlinkSync(req.file.path);

    res.json({ job_id: job.id });
  } catch (error: any) {
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    if (job) await job.update({ status: 'failed' }).catch(() => { });
    sendError(res, error);
  }
});

/**
 * 2. Récupérer la prévisualisation
 */
app.get('/api/v1/po/preview/:job_id', async (req, res) => {
  try {
    const job = await ImportJob.findByPk(req.params.job_id);
    if (!job) return res.status(404).json({ error: 'Job introuvable' });
    res.json(JSON.parse(job.preview_data || '{}'));
  } catch (error) { sendError(res, error); }
});

/**
 * 2b. Dry Run / Prévisualisation PDF (Sans réservation)
 */
app.post('/api/v1/po/dry-run', async (req, res) => {
  try {
    const {
      supplierName, sheetName, articles, supplier_info,
      po_supplier_name, po_supplier_address_line1, po_supplier_address_line2, po_supplier_country,
      po_contact_name, po_contact_email, of_no, client_name, delivery_date, payment_terms, currency
    } = req.body;

    // Filtrer les articles exclus (si géré par le frontend) ou vides
    const validArticles = articles.filter((a: any) => !a.excluded && Number(a.qty) > 0);

    const resolvedCurrency = normalizeCurrencyCode(currency || resolveGroupCurrency({ ...req.body, articles: validArticles }));
    await ensureCurrency(resolvedCurrency);

    const pdfData: PDFData = {
      email: "micha6mail@gmail.com",
      // Use override values if provided, otherwise fallback to supplier_info or defaults
      po_supplier_name: po_supplier_name || supplierName,
      po_supplier_address_line1: po_supplier_address_line1 || supplier_info?.address || '',
      po_supplier_address_line2: po_supplier_address_line2 || '',
      po_supplier_country: po_supplier_country || supplier_info?.country || '',
      po_contact_name: po_contact_name || '',
      po_contact_email: po_contact_email || supplier_info?.email || '',

      date: format(new Date(), 'dd/MM/yyyy'),
      week: `S${getWeek(new Date())}`,
      po_no: 'DRAFT-PREVIEW',
      of_no: of_no || '',
      devise: resolvedCurrency,
      currency_symbol: currencySymbol(resolvedCurrency),
      client: client_name || "AUBADE",
      rows: validArticles.map((a: any, idx: number) => ({
        no: idx + 1,
        ref: a.codeItem,
        description: a.description,
        color: a.color,
        code: a.colorCode,
        qty: Number(a.qty).toFixed(2),
        unit: a.unit,
        price: formatAmount(a.unitPrice, resolvedCurrency),
        total: formatAmount(Number(a.qty) * Number(a.unitPrice), resolvedCurrency)
      })),
      total: formatAmount(validArticles.reduce((sum: number, a: any) => sum + (Number(a.qty) * Number(a.unitPrice)), 0), resolvedCurrency),
      surcharge: formatAmount(0, resolvedCurrency),
      total_ttc: formatAmount(validArticles.reduce((sum: number, a: any) => sum + (Number(a.qty) * Number(a.unitPrice)), 0), resolvedCurrency),
      color_rows: [],
      delivery_date: delivery_date || 'À définir',
      payment_terms: payment_terms || '50% à la commande, 50% à la livraison',
      validation_text: 'PROFORMA - NON VALIDE',
      approver_name: 'Prévisualisation',
    };

    const tempDir = path.join(process.cwd(), 'temp');
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

    const fileName = `PREVIEW-${Date.now()}.pdf`;
    const tempPath = path.join(tempDir, fileName);

    await generatePDF(pdfData, tempPath);

    res.download(tempPath, fileName, (err) => {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    });

  } catch (error) { sendError(res, error); }
});

/**
 * 3. Réserver et Créer le Bon de Commande (Transactionnel)
 */
app.post('/api/po-sequence/next', async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const {
      supplierName, sheetName, articles, supplier_info,
      po_supplier_name, po_supplier_address_line1, po_supplier_address_line2, po_supplier_country,
      po_contact_name, po_contact_email, of_no, client_name, delivery_date, payment_terms, surcharge, validation_text, approver_name, currency
    } = req.body;
    // Support both camelCase (from frontend) and snake_case fallback
    const name = supplierName || req.body.supplier_name;
    const sheet = sheetName || req.body.sheet_name;

    if (!name) throw new Error("Supplier Name is missing");

    const year = new Date().getFullYear();

    // 1. Gérer le fournisseur (Get or Create)
    let supplier = await Supplier.findOne({ where: { name }, transaction: t });
    if (!supplier) {
      let code = generateSupplierCode(name);
      // Vérification collision code
      let existing = await Supplier.findOne({ where: { code }, transaction: t });
      let counter = 1;
      while (existing) {
        code = `${generateSupplierCode(name)}${counter++}`;
        existing = await Supplier.findOne({ where: { code }, transaction: t });
      }
      supplier = await Supplier.create({
        name,
        code,
        ...supplier_info
      }, { transaction: t });
    }

    // 2. Incrémenter la séquence avec Verrouillage (Lock)
    let [seqRecord] = await POSequence.findOrCreate({
      where: { supplier_id: supplier.id, year },
      defaults: { last_sequence: 0 },
      transaction: t,
      lock: t.LOCK.UPDATE
    });

    const nextVal = seqRecord.last_sequence + 1;
    await seqRecord.update({ last_sequence: nextVal }, { transaction: t });

    // Formatage : PO-2026-TIS-001-NOM_FEUILLE
    const seqStr = String(nextVal).padStart(3, '0');
    const sanitizedSheet = (sheet || '').replace(/[^a-z0-9]/gi, '_').substring(0, 20);
    const po_number = `PO-${year}-${supplier.code}-${seqStr}-${sanitizedSheet}`;

    // 3. Créer le PO
    const resolvedCurrency = normalizeCurrencyCode(currency || resolveGroupCurrency({ ...req.body, articles }));
    await ensureCurrency(resolvedCurrency, t);

    const total = articles.reduce((sum: number, a: any) => sum + (Number(a.qty) * Number(a.unitPrice)), 0);
    const po = await PurchaseOrder.create({
      po_number,
      supplier_id: supplier.id,
      sheet_name: sheet,
      status: 'reserved',
      total,
      currency: resolvedCurrency,
      po_supplier_name: po_supplier_name || supplier.name,
      po_supplier_address_line1: po_supplier_address_line1 || supplier.address,
      po_supplier_address_line2: po_supplier_address_line2 || '',
      po_supplier_country: po_supplier_country || supplier.country,
      po_contact_name: po_contact_name || '',
      po_contact_email: po_contact_email || supplier.email,
      of_no: of_no || '',
      client_name: client_name || 'AUBADE',
      surcharge: surcharge || 0,
      validation_text: validation_text || 'Bon pour accord',
      approver_name: approver_name || 'Service Achat',
      delivery_date: delivery_date || 'À définir',
      payment_terms: payment_terms || '50% à la commande, 50% à la livraison',
    }, { transaction: t });

    // 4. Insérer les articles
    const articleRecords = articles.map((a: any, index: number) => ({
      po_id: po.id,
      line_no: index + 1,
      code_item: a.codeItem,
      description: a.description,
      unit: a.unit,
      color: a.color,
      color_code: a.colorCode,
      qty: a.qty,
      unit_price: a.unitPrice,
      total_price: Number(a.qty) * Number(a.unitPrice),
      currency: resolvedCurrency,
      comment: a.comment,
      a_commander_ff_value: String(a.aCommanderFF)
    }));

    await Article.bulkCreate(articleRecords, { transaction: t });

    await AuditLog.create({
      action: 'RESERVE',
      po_id: po.id,
      po_number,
      details: `Réservé pour ${name}`
    }, { transaction: t });

    await t.commit();
    res.json({ po_number, bc_id: po.id });
  } catch (error: any) {
    await t.rollback();
    sendError(res, error);
  }
});

/**
 * 4. Générer le PDF
 */
app.post('/api/v1/po/:id/generate_pdf', async (req, res) => {
  try {
    const po = await PurchaseOrder.findByPk(req.params.id, {
      include: [{ model: Supplier, as: 'supplier' }, { model: Article, as: 'articles' }]
    });

    if (!po) return res.status(404).json({ error: 'Commande introuvable' });

    const supplier = (po as any).supplier;
    const articles = (po as any).articles;
    const now = new Date();
    const year = now.getFullYear();

    const resolvedCurrency = normalizeCurrencyCode(po.currency || 'EUR');

    // Préparation données PDF
    const pdfData: PDFData = {
      email: "micha6mail@gmail.com",
      po_supplier_name: po.po_supplier_name || supplier.name,
      po_supplier_address_line1: po.po_supplier_address_line1 || supplier.address || '',
      po_supplier_address_line2: po.po_supplier_address_line2 || '',
      po_supplier_country: po.po_supplier_country || supplier.country || '',
      po_contact_name: po.po_contact_name || '',
      po_contact_email: po.po_contact_email || supplier.email || '',
      date: format(now, 'dd/MM/yyyy'),
      week: `S${getWeek(now)}`,
      po_no: po.po_number || '',
      of_no: po.of_no || '',
      devise: resolvedCurrency,
      currency_symbol: currencySymbol(resolvedCurrency),
      client: po.client_name || "AUBADE",
      rows: articles.map((a: any) => ({
        no: a.line_no,
        ref: a.code_item,
        description: a.description,
        color: a.color,
        code: a.color_code,
        qty: Number(a.qty).toFixed(2),
        unit: a.unit,
        price: formatAmount(a.unit_price, resolvedCurrency),
        total: formatAmount(a.total_price, resolvedCurrency)
      })),
      total: formatAmount(po.total, resolvedCurrency),
      surcharge: formatAmount(po.surcharge, resolvedCurrency),
      total_ttc: formatAmount(Number(po.total) + Number(po.surcharge || 0), resolvedCurrency),
      color_rows: [],
      delivery_date: po.delivery_date || 'À définir',
      payment_terms: po.payment_terms || '50% à la commande, 50% à la livraison',
      validation_text: po.validation_text || 'Bon pour accord',
      approver_name: po.approver_name || 'Service Achat',
    };

    // Chemin dynamique : output/SUPPLIER_CODE/YEAR/PO_NUMBER.pdf
    const relativeFolder = path.join('output', supplier.code, String(year));
    const fullFolderPath = path.join(process.cwd(), relativeFolder);

    if (!fs.existsSync(fullFolderPath)) fs.mkdirSync(fullFolderPath, { recursive: true });

    const fileName = `${po.po_number.replace(/\//g, '-')}.pdf`;
    const fullPath = path.join(fullFolderPath, fileName);
    const dbPath = path.join(relativeFolder, fileName);

    await generatePDF(pdfData, fullPath);

    await po.update({ status: 'generated', pdf_path: dbPath });
    await AuditLog.create({ action: 'GENERATE_PDF', po_id: po.id, po_number: po.po_number });

    res.json({ success: true, path: dbPath });
  } catch (error: any) {
    const po = await PurchaseOrder.findByPk(req.params.id);
    if (po) await po.update({ status: 'failed' });
    sendError(res, error);
  }
});

/**
 * 5. Téléchargement & Listes
 */
app.get('/api/v1/po/:id/pdf', async (req, res) => {
  const po = await PurchaseOrder.findByPk(req.params.id);
  if (!po || !po.pdf_path) return res.status(404).json({ error: 'PDF introuvable' });
  res.sendFile(path.join(process.cwd(), po.pdf_path));
});

app.get('/api/v1/po', async (req, res) => {
  const pos = await PurchaseOrder.findAll({
    include: [{ model: Supplier, as: 'supplier' }],
    order: [['createdAt', 'DESC']]
  });
  res.json(pos);
});

app.get('/api/v1/audit', async (req, res) => {
  const logs = await AuditLog.findAll({ order: [['createdAt', 'DESC']], limit: 100 });
  res.json(logs);
});

// --- Frontend React en production / Render ---
const distPath = path.join(__dirname, 'dist');

app.use(express.static(distPath));

app.use((req: Request, res: Response) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API introuvable' });
  }

  return res.sendFile(path.join(distPath, 'index.html'));
});

// --- Lancement du serveur ---
async function startServer() {
  try {
    console.log("Démarrage du serveur...");
    console.log(`Port prévu : ${PORT}`);

    console.log("Test de connexion à la base...");
    await sequelize.authenticate();
    console.log("Connexion MySQL/TiDB réussie");

    if (sequelize.getDialect() === "mysql") {
      try {
        await sequelize.query(`
          DELETE FROM articles
          WHERE po_id NOT IN (
            SELECT id FROM purchase_orders
          )
        `);

        console.log("Nettoyage des articles terminé");
      } catch (error) {
        console.warn("Nettoyage ignoré :", error);
      }
    }

    console.log("Synchronisation des modèles...");
    await sequelize.sync({ alter: true });
    console.log("Synchronisation terminée");

    for (const code of ["EUR", "USD", "GBP", "CHF", "JPY", "MGA"]) {
      console.log(`Vérification de la devise ${code}...`);
      await ensureCurrency(code);
    }

    app.listen(PORT, HOST, () => {
      console.log(`🚀 Serveur démarré sur http://${HOST}:${PORT}`);
    });
  } catch (error) {
    console.error("❌ Erreur lors du démarrage :", error);
    process.exit(1);
  }
}

startServer();

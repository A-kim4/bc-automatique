import puppeteer from 'puppeteer';
import handlebars from 'handlebars';
import fs from 'fs';
import path from 'path';
import { format } from 'date-fns';

const TEMPLATE_PATH = path.join(process.cwd(), 'src/templates/bon_commande_exact.html');

export interface PDFData {
  email: string;
  // Editable supplier info for the PO
  po_supplier_name: string;
  po_supplier_address_line1: string;
  po_supplier_address_line2: string;
  po_supplier_country: string;
  po_contact_name: string;
  po_contact_email: string;
  // PO specific editable fields
  date: string;
  week: string;
  po_no: string;
  of_no: string;
  devise: string;
  currency_symbol?: string;
  client: string;
  rows: Array<{
    no: number;
    ref: string;
    description: string;
    color: string;
    code: string;
    qty: string;
    unit: string;
    price: string;
    total: string;
  }>;
  total: string;
  surcharge: string;
  total_ttc: string;
  color_rows: Array<{
    color: string;
    lot1: string;
    lot2: string;
    lot3: string;
    lot4: string;
    lot5: string;
  }>;
  delivery_date: string;
  payment_terms: string;
  validation_text: string;
  approver_name: string;
}

export async function generatePDF(data: PDFData, outputPath: string): Promise<void> {
  const templateHtml = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  
  // Prepare rows HTML
  let rowsHtml = '';
  data.rows.forEach(row => {
    rowsHtml += `
      <tr>
        <td class="center">${row.no}</td>
        <td>${row.ref}</td>
        <td>${row.description}</td>
        <td>${row.color}</td>
        <td class="center">${row.code}</td>
        <td class="right">${row.qty}</td>
        <td class="center">${row.unit}</td>
        <td class="right">${row.price}</td>
        <td class="right">${row.total}</td>
      </tr>
    `;
  });

  let colorRowsHtml = '';
  data.color_rows.forEach(row => {
    colorRowsHtml += `
      <tr>
        <td>${row.color}</td>
        <td>${row.lot1}</td>
        <td>${row.lot2}</td>
        <td>${row.lot3}</td>
        <td>${row.lot4}</td>
        <td>${row.lot5}</td>
      </tr>
    `;
  });

  // Map our data structure to the placeholders expected by the HTML template.
  // This ensures compatibility even if we rename fields in our code.
  const templateContext = {
    ...data,
    supplier_name: data.po_supplier_name,
    supplier_address_line1: data.po_supplier_address_line1,
    supplier_address_line2: data.po_supplier_address_line2,
    supplier_country: data.po_supplier_country,
    contact_name: data.po_contact_name,
    contact_email: data.po_contact_email,
    currency_symbol: data.currency_symbol || data.devise,
    rows_html: new handlebars.SafeString(rowsHtml),
    color_rows_html: new handlebars.SafeString(colorRowsHtml)
  };

  const finalHtml = handlebars.compile(templateHtml)(templateContext);

  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const page = await browser.newPage();
  await page.setContent(finalHtml, { waitUntil: 'networkidle0' });
  
  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  await page.pdf({
    path: outputPath,
    format: 'A4',
    printBackground: true,
    margin: { top: '20px', bottom: '20px', left: '20px', right: '20px' }
  });

  await browser.close();
}

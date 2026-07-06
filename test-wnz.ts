import { parseExcel } from './src/services/parser';
import path from 'path';

async function run() {
  try {
    const file = path.join(process.cwd(), 'BES 8Z PROD OF5000424.xlsx');
    const lines = await parseExcel(file);
    const wnzLines = lines.filter(l => l.supplierCode === 'WNZ' || l.supplierName.toUpperCase().includes('WNZ') || l.supplierName.toUpperCase().includes('WANNEZ'));
    for (const l of wnzLines.slice(0, 10)) {
      console.log(`Supplier: ${l.supplierName}, Code: ${l.codeItem}, Unit: "${l.unit}", Currency: "${l.currency}", Price: ${l.unitPrice}`);
    }
    // Also dump all unique currencies
    const currencies = [...new Set(lines.map(l => l.currency))];
    console.log('\nAll distinct currencies found:', currencies);
    // Check each supplier's currency
    const bySup = new Map<string, string>();
    for (const l of lines) {
      bySup.set(l.supplierName, l.currency);
    }
    console.log('\nCurrency per supplier:');
    for (const [sup, cur] of bySup) {
      console.log(`  ${sup}: ${cur}`);
    }
  } catch (e) {
    console.error(e);
  }
}
run();

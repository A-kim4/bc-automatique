import React, { useState, useEffect, useMemo } from 'react';
import {
  Upload, FileText, CheckCircle, XCircle, Download, Eye,
  ChevronRight, ChevronDown, History, LayoutDashboard, FileUp,
  Loader2, AlertTriangle, Edit3, Search, Settings2, Trash2, Activity
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

// --- Composant Badge de Statut ---
const StatusBadge = ({ status }: { status: string }) => {
  const styles: Record<string, string> = {
    draft: 'bg-slate-100 text-slate-600 border-slate-200',
    reserved: 'bg-amber-50 text-amber-600 border-amber-200',
    generated: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    failed: 'bg-red-50 text-red-600 border-red-200',
    processing: 'bg-blue-50 text-blue-600 border-blue-200',
  };
  return (
    <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider border ${styles[status] || styles.draft}`}>
      {status}
    </span>
  );
};

export default function App() {
  // --- États ---
  const [view, setView] = useState<'dashboard' | 'import' | 'history' | 'preview'>('dashboard');
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);

  // Données
  const [previewData, setPreviewData] = useState<Record<string, any>>({});
  const [pos, setPos] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [currencies, setCurrencies] = useState<any[]>([]);

  // UI States
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ show: boolean, msg: string, type: 'success' | 'error' }>({ show: false, msg: '', type: 'success' });
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [searchHistory, setSearchHistory] = useState('');

  // --- Initialisation ---
  useEffect(() => {
    fetchPOs();
    fetchLogs();
    fetchCurrencies();
  }, []);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ show: true, msg, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 4000);
  };

  // --- Appels API Simmulés/Réels ---
  const fetchPOs = async () => {
    try {
      const res = await fetch('/api/v1/po');
      if (res.ok) setPos(await res.json());
    } catch (err) { console.error(err); }
  };

  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/v1/audit');
      if (res.ok) setLogs(await res.json());
    } catch (err) { console.error(err); }
  };

  const fetchCurrencies = async () => {
    try {
      const res = await fetch('/api/v1/currencies');
      if (res.ok) setCurrencies(await res.json());
    } catch (err) { console.error(err); }
  };

  const currencySymbol = (code?: string) => {
    const normalized = (code || 'EUR').toUpperCase();
    const found = currencies.find((currency: any) => currency.code === normalized);
    return found?.symbol || ({ EUR: '€', USD: '$', GBP: '£', CHF: 'CHF', JPY: '¥', MGA: 'Ar' } as Record<string, string>)[normalized] || normalized;
  };

  const formatMoney = (amount: number, code?: string) => {
    const normalized = (code || 'EUR').toUpperCase();
    const decimals = ['JPY', 'MGA'].includes(normalized) ? 0 : 2;
    return `${Number(amount || 0).toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${currencySymbol(normalized)}`;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileInput = e.target;
    if (!fileInput.files?.[0]) return;

    setLoading(true);
    const formData = new FormData();
    formData.append('file', fileInput.files[0]);

    try {
      const res = await fetch('/api/v1/po/import', { method: 'POST', body: formData });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Erreur lors de l'import Excel");
      }
      const data = await res.json();
      setSelectedJobId(data.job_id);
      await fetchPreview(data.job_id);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
      fileInput.value = '';
    }
  };

  const fetchPreview = async (jobId: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/po/preview/${jobId}`);
      if (!res.ok) throw new Error("Échec de la prévisualisation");
      const data = await res.json();

      // Augmenter les données avec les champs éditables pour le PDF
const augmentedData = Object.keys(data).reduce((acc, key) => {
         const detectedCurrency = data[key].currency || data[key].articles?.find((a: any) => a.currency)?.currency || 'EUR';
         acc[key] = {
           ...data[key],
           // PO-specific editable fields
           po_supplier_name: data[key].supplierName,
           po_supplier_address_line1: data[key].supplier_info?.address || '',
           po_supplier_address_line2: '',
           po_supplier_country: data[key].supplier_info?.country || '',
           po_contact_name: data[key].supplier_info?.contact || '',
           po_contact_email: data[key].supplier_info?.email || '',
           of_no: '',
           client_name: 'AUBADE',
           delivery_date: 'À définir',
           payment_terms: '50% à la commande, 50% à la livraison',
           surcharge: 0,
           currency: detectedCurrency,
           validation_text: 'Bon pour accord',
           approver_name: 'Service Achat',
         };
         return acc;
       }, {} as Record<string, any>);

      setPreviewData(augmentedData);
      if (Object.keys(augmentedData).length > 0) setExpandedGroups([Object.keys(augmentedData)[0]]);
      setView('preview');
      showToast("Fichier analysé avec succès !");
    } catch (err: any) {
      showToast(err.message, 'error');
      setView('import');
    } finally {
      setLoading(false);
    }
  };

  // --- Logique d'Édition Inline ---
  const handleArticleChange = (groupKey: string, articleIdx: number, field: string, value: string | number) => {
    setPreviewData(prev => {
      const newData = { ...prev };
      const article = { ...newData[groupKey].articles[articleIdx] };

      article[field] = value;
      // Recalcul du total si quantité ou prix change
      if (field === 'qty' || field === 'unitPrice') {
        article.totalPrice = Number(article.qty) * Number(article.unitPrice);
      }

      newData[groupKey].articles[articleIdx] = article;
      return newData;
    });
  };

  const handleGroupMetaChange = (groupKey: string, field: string, value: string) => {
    setPreviewData(prev => {
      const current = prev[groupKey];
      const nextGroup = {
        ...current,
        [field]: value,
      };

      if (field === 'currency') {
        nextGroup.articles = current.articles.map((article: any) => ({
          ...article,
          currency: value,
        }));
        nextGroup.has_mixed_currencies = false;
        nextGroup.currencies = [value];
      }

      return {
        ...prev,
        [groupKey]: nextGroup,
      };
    });
  };

  // Toggle "exclu" pour une ligne (checkbox)
  const toggleArticleSelection = (groupKey: string, articleIdx: number) => {
    setPreviewData(prev => {
      const newData = { ...prev };
      const article = { ...newData[groupKey].articles[articleIdx] };
      article.excluded = !article.excluded;
      newData[groupKey].articles[articleIdx] = article;
      return newData;
    });
  };

  const removeArticle = (groupKey: string, articleIdx: number) => {
    setPreviewData(prev => {
      const newData = { ...prev };
      newData[groupKey].articles.splice(articleIdx, 1);
      // Si plus d'articles, on supprime le groupe
      if (newData[groupKey].articles.length === 0) {
        delete newData[groupKey];
        setSelectedGroups(selectedGroups.filter(k => k !== groupKey));
      }
      return newData;
    });
  };

  // --- Logique de Sélection et Génération ---
  const toggleGroupSelection = (key: string) => {
    setSelectedGroups(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const reserveAndGenerate = async (groupKeys: string[]) => {
    setLoading(true);
    let successCount = 0;

    for (const key of groupKeys) {
      const group = previewData[key];

      // Filter out excluded articles before sending
      const validArticles = group.articles.filter((a: any) => !a.excluded && Number(a.qty) > 0);
      if (validArticles.length === 0) {
        showToast(`Aucun article sélectionné pour ${group.supplierName}`, 'error');
        continue;
      }

      const payload = {
        ...group,
        articles: validArticles,
        po_supplier_name: group.po_supplier_name,
        po_supplier_address_line1: group.po_supplier_address_line1,
        po_supplier_address_line2: group.po_supplier_address_line2,
        po_supplier_country: group.po_supplier_country,
        po_contact_name: group.po_contact_name,
        po_contact_email: group.po_contact_email,
        of_no: group.of_no,
        client_name: group.client_name,
        delivery_date: group.delivery_date,
        payment_terms: group.payment_terms,
        surcharge: group.surcharge,
        validation_text: group.validation_text,
        approver_name: group.approver_name,
        currency: group.currency,
      };

      try {
        // 1. Réservation
        const resRes = await fetch('/api/po-sequence/next', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!resRes.ok) {
          const errData = await resRes.json().catch(() => ({}));
          throw new Error(errData.error || "Échec de la réservation");
        }
        const { bc_id, po_number } = await resRes.json();

        // 2. Génération PDF asynchrone (Celery)
        const pdfRes = await fetch(`/api/v1/po/${bc_id}/generate_pdf`, { method: 'POST' });
        if (!pdfRes.ok) {
          const errData = await pdfRes.json().catch(() => ({}));
          throw new Error(errData.error || "Erreur PDF");
        }
        successCount++;

        // Retirer de la prévisualisation une fois généré
        setPreviewData(prev => {
          const next = { ...prev };
          delete next[key];
          return next;
        });

      } catch (err: any) {
        showToast(`Erreur pour ${group.supplierName}: ${err.message}`, 'error');
      }
    }

    if (successCount > 0) {
      showToast(`${successCount} bon(s) de commande généré(s) avec succès !`);
      setSelectedGroups([]);
      fetchPOs();
      fetchLogs();
      if (Object.keys(previewData).length - successCount === 0) setView('dashboard');
    }
    setLoading(false);
  };

  // --- Preview PDF (Dry Run) ---
  const handleDryRun = async (key: string) => {
    setLoading(true);
    try {
      const group = previewData[key];
      const payload = {
        ...group,
        po_supplier_name: group.po_supplier_name,
        po_supplier_address_line1: group.po_supplier_address_line1,
        po_supplier_address_line2: group.po_supplier_address_line2,
        po_supplier_country: group.po_supplier_country,
        po_contact_name: group.po_contact_name,
        po_contact_email: group.po_contact_email,
        of_no: group.of_no,
        client_name: group.client_name,
        delivery_date: group.delivery_date,
        payment_terms: group.payment_terms,
        currency: group.currency,
      };
      const res = await fetch('/api/v1/po/dry-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error("Erreur prévisualisation");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // --- Export CSV ---
  const handleDownloadCSV = (key: string) => {
    const group = previewData[key];
    const headers = ['Ref', 'Description', 'Couleur', 'Quantité', 'Unité', 'Prix Unitaire', 'Total', 'Commentaire'];
    const rows = group.articles
      .filter((a: any) => !a.excluded)
      .map((a: any) => [
        a.codeItem,
        `"${a.description.replace(/"/g, '""')}"`,
        a.color,
        a.qty,
        a.unit,
        a.unitPrice,
        (a.qty * a.unitPrice).toFixed(2),
        `"${(a.comment || '').replace(/"/g, '""')}"`
      ]);

    const csvContent = [headers.join(','), ...rows.map((r: any[]) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PREVIEW_${group.supplierCode}_${group.sheetName}.csv`;
    link.click();
  };

  const handleRegenerate = async (poId: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/po/${poId}/generate_pdf`, { method: 'POST' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Erreur lors de la génération du PDF");
      }
      showToast("PDF généré avec succès !");
      fetchPOs();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // --- Filtres Historique ---
  const filteredHistory = useMemo(() => {
    return pos.filter(po =>
      po.po_number?.toLowerCase().includes(searchHistory.toLowerCase()) ||
      po.supplier?.name?.toLowerCase().includes(searchHistory.toLowerCase())
    );
  }, [pos, searchHistory]);

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">

      {/* SIDEBAR */}
      <aside className="w-72 bg-white border-r border-slate-200 flex flex-col shadow-[4px_0_24px_rgba(0,0,0,0.02)] z-10">
        <div className="p-8 flex items-center gap-4 border-b border-slate-100">
          <div className="w-12 h-12 bg-linear-to-br from-indigo-600 to-violet-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-indigo-200">
            <Settings2 size={24} />
          </div>
          <div>
            <h1 className="font-black text-2xl tracking-tight text-slate-900">BC<span className="text-indigo-600">Auto</span></h1>
            <p className="text-xs font-medium text-slate-400 tracking-widest uppercase">Procurement</p>
          </div>
        </div>

        <nav className="flex-1 px-4 py-8 flex flex-col gap-2">
          {[
            { id: 'dashboard', icon: LayoutDashboard, label: 'Tableau de bord' },
            { id: 'import', icon: FileUp, label: 'Importer Excel' },
            { id: 'preview', icon: Eye, label: 'Prévisualisation', badge: Object.keys(previewData).length },
            { id: 'history', icon: History, label: 'Historique PO' },
          ].map(item => (
            <button
              key={item.id}
              onClick={() => setView(item.id as any)}
              className={`flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all font-medium ${view === item.id
                ? 'bg-indigo-50 text-indigo-700 shadow-sm border border-indigo-100/50'
                : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                }`}
            >
              <div className="flex items-center gap-3">
                <item.icon size={20} className={view === item.id ? 'text-indigo-600' : 'text-slate-400'} />
                {item.label}
              </div>
              {item.badge ? (
                <span className="bg-indigo-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">{item.badge}</span>
              ) : null}
            </button>
          ))}
        </nav>
      </aside>

      {/* MAIN CONTENT */}
      <main className="flex-1 overflow-y-auto relative">
        <div className="max-w-6xl mx-auto p-8 md:p-12 pb-32">

          <header className="mb-12 flex justify-between items-end">
            <div>
              <h2 className="text-4xl font-black text-slate-900 mb-2 capitalize tracking-tight">
                {view === 'preview' ? 'Validation des Commandes' : view.replace('-', ' ')}
              </h2>
              <p className="text-slate-500 font-medium text-lg">
                {view === 'dashboard' && "Vue d'ensemble de votre activité d'achat."}
                {view === 'import' && "Glissez un fichier Excel d'export pour générer vos PDF."}
                {view === 'preview' && "Vérifiez, corrigez et validez les lignes avant génération."}
                {view === 'history' && "Retrouvez et téléchargez tous les bons générés."}
              </p>
            </div>
            {loading && <Loader2 className="animate-spin text-indigo-600" size={32} />}
          </header>

          <AnimatePresence mode="wait">

            {/* VUE DASHBOARD */}
            {view === 'dashboard' && (
              <motion.div key="dashboard" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden">
                    <div className="absolute -right-4 -top-4 w-24 h-24 bg-slate-50 rounded-full z-0"></div>
                    <p className="text-slate-500 font-bold uppercase tracking-widest text-xs mb-2 relative z-10">Total Commandes</p>
                    <p className="text-5xl font-black text-slate-900 relative z-10">{pos.length}</p>
                  </div>
                  <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden">
                    <div className="absolute -right-4 -top-4 w-24 h-24 bg-emerald-50 rounded-full z-0"></div>
                    <p className="text-emerald-600 font-bold uppercase tracking-widest text-xs mb-2 relative z-10">Générées avec succès</p>
                    <p className="text-5xl font-black text-emerald-600 relative z-10">{pos.filter(p => p.status === 'generated').length}</p>
                  </div>
                  <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm relative overflow-hidden">
                    <div className="absolute -right-4 -top-4 w-24 h-24 bg-amber-50 rounded-full z-0"></div>
                    <p className="text-amber-600 font-bold uppercase tracking-widest text-xs mb-2 relative z-10">En cours / Erreur</p>
                    <p className="text-5xl font-black text-amber-600 relative z-10">{pos.filter(p => p.status !== 'generated').length}</p>
                  </div>
                </div>

                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Activity size={20} className="text-indigo-600" /> Journal d'Audit Récent
                    </h3>
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="bg-white border-b border-slate-100">
                      <tr>
                        <th className="px-6 py-4 font-bold text-slate-400 uppercase tracking-widest text-xs">Action</th>
                        <th className="px-6 py-4 font-bold text-slate-400 uppercase tracking-widest text-xs">PO #</th>
                        <th className="px-6 py-4 font-bold text-slate-400 uppercase tracking-widest text-xs">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {logs.slice(0, 8).map(log => (
                        <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-6 py-4 font-semibold text-slate-700">{log.action}</td>
                          <td className="px-6 py-4 font-mono text-slate-500">{log.po_number || '-'}</td>
                          <td className="px-6 py-4 text-slate-400">{new Date(log.createdAt).toLocaleString('fr-FR')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {/* VUE IMPORT */}
            {view === 'import' && (
              <motion.div key="import" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="max-w-3xl mx-auto mt-10">
                <div className="relative group">
                  <div className="absolute inset-0 bg-linear-to-r from-indigo-500 to-violet-500 rounded-[3rem] blur-xl opacity-20 group-hover:opacity-40 transition-opacity duration-500"></div>
                  <div className="relative bg-white p-16 rounded-[3rem] border-2 border-dashed border-indigo-200 flex flex-col items-center text-center gap-6 hover:border-indigo-500 hover:bg-indigo-50/30 transition-all cursor-pointer">
                    <input type="file" accept=".xlsx,.xls" onChange={handleFileUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" />
                    <div className="w-24 h-24 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600 group-hover:scale-110 group-hover:bg-indigo-600 group-hover:text-white transition-all duration-300 shadow-xl shadow-indigo-100">
                      <Upload size={40} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 mb-3">Glissez votre fichier de Préproduction</h3>
                      <p className="text-slate-500 text-lg">Ou cliquez pour parcourir. Le système filtrera automatiquement les lignes <span className="font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded">A COMMANDER FF</span>.</p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* VUE PREVIEW (ÉDITABLE) */}
            {view === 'preview' && (
              <motion.div key="preview" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-6">

                {Object.keys(previewData).length === 0 ? (
                  <div className="text-center py-20 bg-white rounded-3xl border border-slate-200">
                    <AlertTriangle className="mx-auto text-amber-400 mb-4" size={48} />
                    <h3 className="text-xl font-bold">Aucune commande détectée</h3>
                    <p className="text-slate-500 mt-2">Le fichier ne contient aucune ligne avec une quantité dans "A COMMANDER FF".</p>
                  </div>
) : (
                   Object.keys(previewData).map(key => {
                     const group = previewData[key];
                     const isExpanded = expandedGroups.includes(key);
                     const isSelected = selectedGroups.includes(key);
                     const groupCurrencySymbol = currencySymbol(group.currency || 'EUR');
                     const groupTotal = group.articles.reduce((s: number, a: any) => s + (a.excluded ? 0 : Number(a.totalPrice || 0)), 0);
                     const hasErrors = group.articles.some((a: any) => !a.unitPrice || !a.qty);

                    return (
                      <div key={key} className={`bg-white rounded-3xl border-2 transition-all shadow-sm overflow-hidden ${isSelected ? 'border-indigo-500 ring-4 ring-indigo-50' : 'border-slate-200 hover:border-slate-300'}`}>

                        {/* Header de l'accordéon */}
                        <div className="p-6 flex items-center gap-4 cursor-pointer" onClick={() => setExpandedGroups(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])}>

                          <div className="pt-1" onClick={e => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleGroupSelection(key)}
                              className="w-6 h-6 text-indigo-600 border-slate-300 rounded-lg focus:ring-indigo-500 cursor-pointer"
                            />
                          </div>

                          <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center text-slate-500">
                            {isExpanded ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
                          </div>

                          <div className="flex-1 mr-4">
                            <div className="flex items-center gap-3">
                              <h4 className="font-black text-xl text-slate-800">{group.supplierName}</h4>
                              {hasErrors && <span className="bg-red-100 text-red-700 text-[10px] px-2 py-1 rounded-full font-bold flex items-center gap-1"><AlertTriangle size={12} /> Données manquantes</span>}
                            </div>
                            <p className="text-sm text-slate-500 font-medium mt-1">Feuille: <span className="text-slate-700">{group.sheetName}</span> • {group.articles.length} articles à commander</p>
                          </div>

                          <div className="text-right flex items-center gap-6">
                            <div>
                              <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mb-1">Montant Estimé</p>
                              <p className="font-black text-2xl text-indigo-600">{formatMoney(groupTotal, group.currency)}</p>
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDryRun(key); }}
                                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold rounded-xl transition-all flex items-center gap-2"
                                title="Prévisualiser PDF (Dry Run)"
                              >
                                <Eye size={18} />
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDownloadCSV(key); }}
                                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-bold rounded-xl transition-all flex items-center gap-2"
                                title="Télécharger CSV"
                              >
                                <Download size={18} />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  reserveAndGenerate([key]);
                                }}
                                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-xl shadow-lg shadow-indigo-200 transition-all flex items-center gap-2"
                              >
                                <FileText size={18} /> Générer
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Contenu Éditable */}
                        {isExpanded && (
                          <>
                            <div className="border-t border-slate-100 bg-white p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Fournisseur (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_supplier_name}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_supplier_name', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Adresse Ligne 1 (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_supplier_address_line1}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_supplier_address_line1', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Adresse Ligne 2 (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_supplier_address_line2}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_supplier_address_line2', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Pays (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_supplier_country}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_supplier_country', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Contact Nom (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_contact_name}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_contact_name', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Contact Email (PDF)</label>
                                <input
                                  type="text"
                                  value={group.po_contact_email}
                                  onChange={(e) => handleGroupMetaChange(key, 'po_contact_email', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>

                            <div className="border-t border-slate-100 bg-white p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">OF No</label>
                                <input
                                  type="text"
                                  value={group.of_no}
                                  onChange={(e) => handleGroupMetaChange(key, 'of_no', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Client</label>
                                <input
                                  type="text"
                                  value={group.client_name}
                                  onChange={(e) => handleGroupMetaChange(key, 'client_name', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Surcharge</label>
                                <input
                                  type="number" step="0.01"
                                  value={group.surcharge}
                                  onChange={(e) => handleGroupMetaChange(key, 'surcharge', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Devise</label>
                                <select
                                  value={group.currency || 'EUR'}
                                  onChange={(e) => handleGroupMetaChange(key, 'currency', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                >
                                  {currencies.length === 0 && (
                                    <>
                                      <option value="EUR">EUR (€)</option>
                                      <option value="USD">USD ($)</option>
                                      <option value="GBP">GBP (£)</option>
                                      <option value="CHF">CHF</option>
                                      <option value="JPY">JPY (¥)</option>
                                      <option value="MGA">MGA (Ar)</option>
                                    </>
                                  )}
                                  {currencies.map((currency: any) => (
                                    <option key={currency.code} value={currency.code}>
                                      {currency.code} {currency.symbol ? `(${currency.symbol})` : ''}
                                    </option>
                                  ))}
                                </select>
                                {group.has_mixed_currencies && (
                                  <p className="mt-1 text-xs font-semibold text-amber-600">
                                    Plusieurs devises détectées dans Excel : {(group.currencies || []).join(', ')}. La devise sélectionnée sera utilisée pour ce BC.
                                  </p>
                                )}
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Texte de validation</label>
                                <input
                                  type="text"
                                  value={group.validation_text}
                                  onChange={(e) => handleGroupMetaChange(key, 'validation_text', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Nom Approbateur</label>
                                <input
                                  type="text"
                                  value={group.approver_name}
                                  onChange={(e) => handleGroupMetaChange(key, 'approver_name', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>

                            <div className="border-t border-slate-100 bg-white p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Date de livraison</label>
                                <input
                                  type="text"
                                  value={group.delivery_date}
                                  onChange={(e) => handleGroupMetaChange(key, 'delivery_date', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Conditions de paiement</label>
                                <input
                                  type="text"
                                  value={group.payment_terms}
                                  onChange={(e) => handleGroupMetaChange(key, 'payment_terms', e.target.value)}
                                  className="w-full mt-2 p-2.5 border border-slate-200 bg-slate-50/50 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>

                            <div className="border-t border-slate-100 bg-slate-50/50 p-6 overflow-x-auto">
                              <table className="w-full text-sm text-left">
                                <thead>
                                  <tr className="text-slate-400 uppercase text-[10px] font-black tracking-widest border-b border-slate-200">
                                    <th className="pb-3 px-2 w-8">
                                      <input type="checkbox" disabled className="w-4 h-4 rounded border-slate-300 bg-slate-100" />
                                    </th>
                                    <th className="pb-3 px-2">Ref Item</th>
                                    <th className="pb-3 px-2">Description</th>
                                    <th className="pb-3 px-2">Couleur</th>
                                    <th className="pb-3 px-2 w-24">Quantité</th>
                                    <th className="pb-3 px-2 w-28">Prix Unitaire</th>
                                    <th className="pb-3 px-2 w-32">Total</th>
                                    <th className="pb-3 px-2 w-48">Commentaire</th>
                                    <th className="pb-3 px-2"></th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {group.articles.map((art: any, idx: number) => {
                                    const isRowError = !art.unitPrice || !art.qty;
                                    const isExcluded = !!art.excluded;
                                    return (
                                      <tr key={idx} className={`hover:bg-white transition-colors ${isRowError ? 'bg-red-50/30' : ''} ${isExcluded ? 'opacity-40 grayscale' : ''}`}>
                                        <td className="py-3 px-2">
                                          <input
                                            type="checkbox"
                                            checked={!isExcluded}
                                            onChange={() => toggleArticleSelection(key, idx)}
                                            className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 cursor-pointer"
                                          />
                                        </td>
                                        <td className="py-3 px-2 font-bold text-slate-700">{art.codeItem}</td>
                                        <td className="py-3 px-2 text-slate-600 max-w-50 truncate" title={art.description}>{art.description}</td>
                                        <td className="py-3 px-2 text-slate-500"><span className="bg-slate-200 text-slate-700 px-2 py-0.5 rounded text-xs">{art.colorCode}</span> {art.color}</td>

                                        {/* Inputs Éditables */}
                                        <td className="py-3 px-2">
                                          <input
                                            type="number"
                                            value={art.qty}
                                            onChange={(e) => handleArticleChange(key, idx, 'qty', e.target.value)}
                                            className={`w-full p-2 border rounded-lg text-right font-bold focus:ring-2 focus:ring-indigo-500 outline-none ${!art.qty ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-white'}`}
                                          />
                                        </td>
                                        <td className="py-3 px-2 relative">
                                          <input
                                            type="number" step="0.01"
                                            value={art.unitPrice}
                                            onChange={(e) => handleArticleChange(key, idx, 'unitPrice', e.target.value)}
                                            className={`w-full p-2 pr-6 border rounded-lg text-right font-medium focus:ring-2 focus:ring-indigo-500 outline-none ${!art.unitPrice ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-white'}`}
                                          />
                                          <span className="absolute right-4 top-5 text-slate-400 text-xs">{groupCurrencySymbol}</span>
                                        </td>
                                        <td className="py-3 px-2 text-right font-black text-indigo-600 bg-indigo-50/30 rounded-lg">
                                          {formatMoney(Number(art.totalPrice || 0), group.currency)}
                                        </td>
                                        <td className="py-3 px-2">
                                          <input
                                            type="text"
                                            placeholder="Note optionnelle..."
                                            value={art.comment || ''}
                                            onChange={(e) => handleArticleChange(key, idx, 'comment', e.target.value)}
                                            className="w-full p-2 border border-slate-200 bg-white rounded-lg text-sm text-slate-600 focus:ring-2 focus:ring-indigo-500 outline-none"
                                          />
                                        </td>
                                        <td className="py-3 px-2 text-right">
                                          <button onClick={() => removeArticle(key, idx)} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors" title="Supprimer la ligne">
                                            <Trash2 size={16} />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}

                {/* Barre d'action flottante (Bulk Actions) */}
                <AnimatePresence>
                  {selectedGroups.length > 0 && (
                    <motion.div
                      initial={{ y: 100, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: 100, opacity: 0 }}
                      className="fixed bottom-10 left-1/2 transform -translate-x-1/2 ml-36 bg-slate-900 text-white px-6 py-4 rounded-full shadow-2xl flex items-center gap-6 z-50 border border-slate-700"
                    >
                      <div className="flex items-center gap-3">
                        <span className="bg-indigo-500 text-white w-8 h-8 rounded-full flex items-center justify-center font-bold">{selectedGroups.length}</span>
                        <span className="font-medium">Fournisseurs sélectionnés</span>
                      </div>
                      <div className="w-px h-8 bg-slate-700"></div>
                      <button
                        onClick={() => reserveAndGenerate(selectedGroups)}
                        className="bg-emerald-500 hover:bg-emerald-400 text-white px-6 py-2.5 rounded-full font-bold transition-colors flex items-center gap-2 shadow-lg shadow-emerald-500/20"
                      >
                        <FileText size={18} /> Réserver & Générer PDF
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

              </motion.div>
            )}

            {/* VUE HISTORIQUE */}
            {view === 'history' && (
              <motion.div key="history" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-[70vh]">
                <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                  <div className="relative w-96">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input
                      type="text"
                      placeholder="Rechercher par N° PO, Fournisseur..."
                      value={searchHistory}
                      onChange={(e) => setSearchHistory(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>
                <div className="flex-1 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-white border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="px-8 py-4 font-bold text-slate-400 uppercase tracking-widest text-[10px]">PO Number</th>
                        <th className="px-8 py-4 font-bold text-slate-400 uppercase tracking-widest text-[10px]">Fournisseur</th>
                        <th className="px-8 py-4 font-bold text-slate-400 uppercase tracking-widest text-[10px]">Statut</th>
                        <th className="px-8 py-4 font-bold text-slate-400 uppercase tracking-widest text-[10px]">Total TTC</th>
                        <th className="px-8 py-4 font-bold text-slate-400 uppercase tracking-widest text-[10px] text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistory.map(po => (
                        <tr key={po.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-8 py-4 font-black text-slate-700">{po.po_number}</td>
                          <td className="px-8 py-4 font-medium text-slate-600">{po.supplier?.name}</td>
                          <td className="px-8 py-4"><StatusBadge status={po.status} /></td>
                          <td className="px-8 py-4 font-bold text-indigo-600">{Number(po.total).toLocaleString('fr-FR')} €</td>
                          <td className="px-8 py-4 text-right">
                            <div className="flex justify-end gap-2">
                              {po.status === 'generated' && (
                                <a href={`/api/v1/po/${po.id}/pdf`} target="_blank" rel="noreferrer" className="p-2 bg-indigo-50 text-indigo-600 rounded-xl hover:bg-indigo-600 hover:text-white transition-all shadow-sm" title="Télécharger PDF">
                                  <Download size={18} />
                                </a>
                              )}
                              {(po.status === 'reserved' || po.status === 'failed') && (
                                <button onClick={() => handleRegenerate(po.id)} className="p-2 bg-amber-50 text-amber-600 rounded-xl hover:bg-amber-600 hover:text-white transition-all shadow-sm" title="Générer le PDF">
                                  <FileText size={18} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredHistory.length === 0 && (
                        <tr><td colSpan={5} className="text-center py-10 text-slate-500 italic">Aucun résultat trouvé.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* TOASTS COMPONENT */}
      <AnimatePresence>
        {toast.show && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.9 }}
            className={`fixed bottom-8 right-8 flex items-center gap-3 px-6 py-4 rounded-2xl shadow-2xl z-100 border ${toast.type === 'error' ? 'bg-red-600 border-red-500 text-white' : 'bg-slate-900 border-slate-700 text-white'
              }`}
          >
            {toast.type === 'error' ? <XCircle size={24} className="text-red-200" /> : <CheckCircle size={24} className="text-emerald-400" />}
            <span className="font-medium">{toast.msg}</span>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  FileCode2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Settings,
  Upload,
  Users,
  Building2,
  ShieldCheck,
  Key,
  Target,
  Trash2,
  Plus,
  Edit3,
  Archive,
  X,
  FileSpreadsheet,
  Copy,
  ExternalLink,
  Mail,
  MessageSquare,
  Check,
  Lock,
} from 'lucide-react';
import { PlanGateCard } from './PlanGateCard';
import {
  SUBSCRIPTION_PLANS,
  canCreateAdditionalClient,
  hasPlanEntitlement,
  type SubscriptionPlanId,
} from '../subscriptionPlans';
import {
  CAClientProfile,
  TallySettings,
  DEFAULT_TALLY_SETTINGS,
  Gstr2bPortalInvoice,
  Gstr2bSection,
  ReconciliationRow,
  ReconciliationStatus,
  TeamMemberRecord,
  FirmRole,
  UserApiKeyRecord,
  AccuracyGroundTruthRow,
  AccuracyComparisonMode,
  AccuracyEvaluationResult,
} from '../caWorkspaceTypes';
import {
  validateBillsForTallyExport,
  downloadTallyPrimeXml,
  exportZohoBooksCsv,
  exportBusyCompatibleExcel,
  ZOHO_BOOKS_COLUMN_MAPPING_DOCS,
  BUSY_EXCEL_COLUMN_MAPPING_DOCS,
} from '../tallyAndExports';
import {
  formatAccountDeletionSummary,
  type AccountDataDeletionResult,
} from '../accountDeletion';
import {
  GSTR2B_SECTIONS,
  isNoteSection,
  parseGstr2bJsonString,
  parseGstr2bExcelBuffer,
  buildSampleGstr2bFromBooks,
  reconcileBooksWithGstr2b,
  exportReconciliationReportToExcel,
  groupVendorFollowUps,
  formatVendorFollowUpMessage,
  buildWhatsAppShareUrl,
  buildVendorMailtoUrl,
  exportVendorFollowUpExcel,
  exportSingleVendorExcel,
  buildGstr3bTable4Working,
  buildHsnPurchaseSummary,
  exportGstr3bAndHsnExcel,
  parseGroundTruthExcel,
  evaluateExtractionAccuracy,
  exportAccuracyReportToExcel,
} from '../gstr2bReconciliation';

// ============================================================================
// 1. TALLY EXPORT & SETTINGS MODAL + ZOHO BOOKS & BUSY EXPORTS (PART 1)
// ============================================================================

export interface TallyExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  bills: any[];
  tallySettings: TallySettings;
  onSaveTallySettings: (next: TallySettings) => void | Promise<void>;
  onJumpToFixBill: (billId: string) => void;
  activeClientName?: string;
  activePlanId?: SubscriptionPlanId;
  isSignedIn?: boolean;
  activatingPlanId?: SubscriptionPlanId | null;
  onSelectSubscriptionPlan?: (planId: SubscriptionPlanId) => void;
  showToast?: (msg: string) => void;
}

export const TallyExportModal: React.FC<TallyExportModalProps> = ({
  isOpen,
  onClose,
  bills,
  tallySettings,
  onSaveTallySettings,
  onJumpToFixBill,
  activeClientName = 'Client',
  activePlanId = 'starter',
  isSignedIn = false,
  activatingPlanId = null,
  onSelectSubscriptionPlan,
  showToast,
}) => {
  const [localSettings, setLocalSettings] = useState<TallySettings>(tallySettings || DEFAULT_TALLY_SETTINGS);
  const [approvedOnly, setApprovedOnly] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'validate' | 'settings' | 'mappings'>('validate');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  React.useEffect(() => {
    setLocalSettings(tallySettings || DEFAULT_TALLY_SETTINGS);
  }, [tallySettings]);

  const candidateBills = useMemo(() => {
    if (!approvedOnly) return bills;
    return bills.filter((b) => {
      const st = String(b.approvalStatus || 'Approved').toLowerCase();
      return st === 'approved';
    });
  }, [bills, approvedOnly]);

  const validation = useMemo(() => {
    return validateBillsForTallyExport(candidateBills, localSettings);
  }, [candidateBills, localSettings]);

  if (!isOpen) return null;

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await onSaveTallySettings(localSettings);
      setSettingsSavedMsg('Tally settings saved to workspace.');
      if (showToast) showToast('Tally ledger settings saved.');
      setTimeout(() => setSettingsSavedMsg(''), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportTallyXml = (includeBlocked: boolean) => {
    const targetBills = includeBlocked ? candidateBills : validation.validBills;
    if (targetBills.length === 0) return;
    const safeClientSlug = activeClientName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Client';
    downloadTallyPrimeXml(targetBills, localSettings, `CASaarthiAI_TallyPrime_${safeClientSlug}.xml`);
    if (showToast) {
      showToast(`Exported ${targetBills.length} voucher(s) to TallyPrime XML.`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-4 sm:my-8">
        {/* Header */}
        <div className="flex items-start sm:items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-300 dark:border-slate-700">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <FileCode2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                TallyPrime XML, Zoho Books &amp; Busy Export Center
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 truncate">
                Client: <span className="text-indigo-700 dark:text-indigo-300 font-semibold">{activeClientName}</span> • Pre-export GST &amp; voucher validation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700/60 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              onClick={() => setActiveTab('validate')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                activeTab === 'validate'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              1. Pre-Export Validation ({candidateBills.length})
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                activeTab === 'settings'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              2. Tally Ledger Settings
            </button>
            <button
              onClick={() => setActiveTab('mappings')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                activeTab === 'mappings'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              3. Zoho &amp; Busy Mappings
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={approvedOnly}
              onChange={(e) => setApprovedOnly(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Include only Approved bills</span>
          </label>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 max-h-[72vh] overflow-y-auto space-y-5 sm:space-y-6">
          {activeTab === 'validate' && (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700">
                  <div className="text-xs text-slate-600 dark:text-slate-400">Total Selected Bills</div>
                  <div className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">{candidateBills.length}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
                    Company: <span className="text-slate-800 dark:text-slate-200">{localSettings.companyName}</span>
                  </div>
                </div>
                <div className="p-3.5 sm:p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-700/40">
                  <div className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Ready for Tally Import
                  </div>
                  <div className="text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                    {validation.validBills.length}
                  </div>
                  <div className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 mt-1">
                    Passed invoice no, date, GSTIN &amp; tax checks
                  </div>
                </div>
                <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/40">
                  <div className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Blocked Bills Requiring Attention
                  </div>
                  <div className="text-xl sm:text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">
                    {validation.blockedIssues.length}
                  </div>
                  <div className="text-[11px] text-amber-800/90 dark:text-amber-300/80 mt-1">
                    Fix now or skip blocked bills during export
                  </div>
                </div>
              </div>

              {/* Blocked Bills List */}
              {validation.blockedIssues.length > 0 ? (
                <div className="space-y-3">
                  <h3 className="text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Bills Blocked by Pre-Export Validation ({validation.blockedIssues.length})</span>
                  </h3>
                  <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[540px]">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3">Supplier / Party</th>
                          <th className="py-2.5 px-3">Invoice No</th>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Total (₹)</th>
                          <th className="py-2.5 px-3">Blocking Reasons</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                        {validation.blockedIssues.map((issue) => (
                          <tr key={issue.billId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{issue.shopName}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">{issue.invoiceNumber}</td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{issue.billDate}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                              ₹{issue.grandTotal.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3">
                              <ul className="space-y-1">
                                {issue.reasons.map((r, idx) => (
                                  <li key={idx} className="text-amber-800 dark:text-amber-300 flex items-center gap-1">
                                    <span>•</span> {r}
                                  </li>
                                ))}
                              </ul>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                onClick={() => {
                                  onJumpToFixBill(issue.billId);
                                  onClose();
                                }}
                                className="px-2.5 py-1 rounded-md bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-500/30 font-semibold"
                              >
                                Fix now
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-700/40 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  All {candidateBills.length} selected bills passed pre-export validation and are ready for TallyPrime XML import.
                </div>
              )}

              {/* Export Buttons */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleExportTallyXml(false)}
                    disabled={validation.validBills.length === 0}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-2 shadow-lg"
                  >
                    <Download className="w-4 h-4" />
                    {validation.blockedIssues.length > 0
                      ? `Skip Blocked & Export Valid to Tally XML (${validation.validBills.length})`
                      : `Export to TallyPrime XML (${validation.validBills.length})`}
                  </button>

                  {validation.blockedIssues.length > 0 && (
                    <button
                      onClick={() => handleExportTallyXml(true)}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-300 dark:border-slate-700"
                    >
                      Force Export All ({candidateBills.length})
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasPlanEntitlement(activePlanId, 'zohoAndBusyExports') ? (
                    <>
                      <button
                        onClick={() =>
                          exportZohoBooksCsv(
                            validation.validBills.length > 0 ? validation.validBills : candidateBills,
                            `CASaarthiAI_ZohoBooks_${activeClientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`
                          )
                        }
                        disabled={candidateBills.length === 0}
                        className="px-3.5 py-2 rounded-xl bg-emerald-700/80 hover:bg-emerald-600 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Zoho Books CSV
                      </button>
                      <button
                        onClick={() =>
                          exportBusyCompatibleExcel(
                            validation.validBills.length > 0 ? validation.validBills : candidateBills,
                            `CASaarthiAI_Busy_${activeClientName.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`
                          )
                        }
                        disabled={candidateBills.length === 0}
                        className="px-3.5 py-2 rounded-xl bg-amber-700/80 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Busy Excel (.xlsx)
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={activatingPlanId === 'pro'}
                        onClick={() => {
                          if (onSelectSubscriptionPlan) {
                            onSelectSubscriptionPlan('pro');
                          } else if (showToast) {
                            showToast('Zoho Books CSV requires CA Practice Pro (₹0 Launch Offer).');
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        {isSignedIn ? 'Zoho Books (Pro · ₹0 Offer)' : 'Zoho Books (Sign In · Pro)'}
                      </button>
                      <button
                        type="button"
                        disabled={activatingPlanId === 'pro'}
                        onClick={() => {
                          if (onSelectSubscriptionPlan) {
                            onSelectSubscriptionPlan('pro');
                          } else if (showToast) {
                            showToast('Busy Excel export requires CA Practice Pro (₹0 Launch Offer).');
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        {isSignedIn ? 'Busy Excel (Pro · ₹0 Offer)' : 'Busy Excel (Sign In · Pro)'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tally Company Name (SVCURRENTCOMPANY)
                  </label>
                  <input
                    type="text"
                    value={localSettings.companyName}
                    onChange={(e) => setLocalSettings({ ...localSettings, companyName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                    placeholder="e.g. Sharma & Associates Client Books"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Default Voucher Type
                  </label>
                  <select
                    value={localSettings.defaultVoucherType}
                    onChange={(e) =>
                      setLocalSettings({
                        ...localSettings,
                        defaultVoucherType: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  >
                    <option value="Purchase">Purchase</option>
                    <option value="Journal">Journal</option>
                    <option value="Sales">Sales</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Purchase Ledger Name (Debit Taxable Value)
                  </label>
                  <input
                    type="text"
                    value={localSettings.purchaseLedgerName}
                    onChange={(e) =>
                      setLocalSettings({ ...localSettings, purchaseLedgerName: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Input CGST Ledger Name
                  </label>
                  <input
                    type="text"
                    value={localSettings.cgstLedgerName}
                    onChange={(e) => setLocalSettings({ ...localSettings, cgstLedgerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Input SGST Ledger Name
                  </label>
                  <input
                    type="text"
                    value={localSettings.sgstLedgerName}
                    onChange={(e) => setLocalSettings({ ...localSettings, sgstLedgerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Input IGST Ledger Name
                  </label>
                  <input
                    type="text"
                    value={localSettings.igstLedgerName}
                    onChange={(e) => setLocalSettings({ ...localSettings, igstLedgerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Round-Off Ledger Name
                  </label>
                  <input
                    type="text"
                    value={localSettings.roundOffLedgerName}
                    onChange={(e) =>
                      setLocalSettings({ ...localSettings, roundOffLedgerName: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <div className="flex items-center pt-5">
                  <label className="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localSettings.autoCreateMissingPartyLedgers}
                      onChange={(e) =>
                        setLocalSettings({
                          ...localSettings,
                          autoCreateMissingPartyLedgers: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-indigo-600"
                    />
                    <span>
                      Auto-create missing Supplier Party Ledgers under <b>Sundry Creditors</b> in XML
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="text-xs text-emerald-700 dark:text-emerald-400">{settingsSavedMsg}</div>
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                >
                  {savingSettings ? 'Saving...' : 'Save Tally Settings'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'mappings' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                  Zoho Books Bill Import CSV Column Mapping
                </h3>
                <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-3">Zoho Books Column</th>
                        <th className="py-2 px-3">CA Saarthi AI Field</th>
                        <th className="py-2 px-3">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {ZOHO_BOOKS_COLUMN_MAPPING_DOCS.map((row, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-mono text-indigo-700 dark:text-indigo-300">{row.column}</td>
                          <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-200">{row.source}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{row.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                  Busy Accounting Software Purchase Excel Column Mapping
                </h3>
                <div className="border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-3">Busy Excel Column</th>
                        <th className="py-2 px-3">CA Saarthi AI Field</th>
                        <th className="py-2 px-3">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {BUSY_EXCEL_COLUMN_MAPPING_DOCS.map((row, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 font-mono text-amber-800 dark:text-amber-300">{row.column}</td>
                          <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-200">{row.source}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{row.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. GSTR-2B RECONCILIATION TAB (PART 2)
// ============================================================================

export interface Gstr2bReconciliationTabProps {
  bills: any[];
  activeClient?: CAClientProfile;
  activeClientName?: string;
  showToast?: (msg: string) => void;
}

const RECON_STATUS_META: Array<{ code: ReconciliationStatus; label: string }> = [
  { code: 'MATCHED', label: 'Matched' },
  { code: 'AMOUNT_MISMATCH', label: 'Amount Mismatch' },
  { code: 'DATE_MISMATCH', label: 'Date Mismatch' },
  { code: 'INVOICE_NO_MISMATCH', label: 'Invoice Number Mismatch (probable)' },
  { code: 'IN_BOOKS_NOT_2B', label: 'In Books but Not in 2B' },
  { code: 'IN_2B_NOT_BOOKS', label: 'In 2B but Not in Books' },
];

const SECTION_META: Array<{ code: Gstr2bSection; label: string; shortLabel: string }> = [
  { code: 'B2B', label: 'B2B Invoices', shortLabel: 'B2B' },
  { code: 'B2BA', label: 'B2BA Amended', shortLabel: 'B2BA' },
  { code: 'CDNR', label: 'CDNR (CN / DN)', shortLabel: 'CDNR' },
  { code: 'CDNRA', label: 'CDNRA Amended', shortLabel: 'CDNRA' },
];

export const Gstr2bReconciliationTab: React.FC<Gstr2bReconciliationTabProps> = ({
  bills,
  activeClient,
  activeClientName,
  showToast,
}) => {
  const clientDisplayName = activeClient?.name || activeClientName || 'Default Client';
  const [portalInvoices, setPortalInvoices] = useState<Gstr2bPortalInvoice[]>([]);
  const [loadedSectionCounts, setLoadedSectionCounts] = useState<Record<Gstr2bSection, number> | null>(null);
  const [parseError, setParseError] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [toleranceRs, setToleranceRs] = useState<number>(1);
  const [periodFilter, setPeriodFilter] = useState<string>('ALL');
  const [approvedOnly, setApprovedOnly] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | Gstr2bSection>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [manualOverrides, setManualOverrides] = useState<
    Record<string, { status?: ReconciliationStatus; note?: string }>
  >({});
  const [followUpOpen, setFollowUpOpen] = useState<boolean>(false);
  const [selectedVendorKey, setSelectedVendorKey] = useState<string>('');
  const [vendorSearch, setVendorSearch] = useState<string>('');
  const [followUpChannel, setFollowUpChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [vendorContacts, setVendorContacts] = useState<
    Record<string, { phone?: string; email?: string }>
  >({});
  const [copiedVendorKey, setCopiedVendorKey] = useState<string>('');
  const [gstr3bOpen, setGstr3bOpen] = useState<boolean>(false);
  const [gstr3bTab, setGstr3bTab] = useState<'table4' | 'hsn'>('table4');
  const [hsnSearch, setHsnSearch] = useState<string>('');
  const [hsnMissingOnly, setHsnMissingOnly] = useState<boolean>(false);

  const formatCountsSummary = (counts: Record<Gstr2bSection, number>) =>
    GSTR2B_SECTIONS.filter((sec) => counts[sec] > 0)
      .map((sec) => `${sec}: ${counts[sec]}`)
      .join(' · ');

  const handleUploadGstr2bFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    setUploadedFileName(file.name);

    if (file.name.toLowerCase().endsWith('.json')) {
      const text = await file.text();
      const res = parseGstr2bJsonString(text);
      if (res.error) {
        setParseError(res.error);
        setLoadedSectionCounts(null);
      } else {
        setPortalInvoices(res.invoices);
        setLoadedSectionCounts(res.sectionCounts);
        if (showToast) {
          showToast(
            `Parsed ${res.invoices.length} GSTR-2B record(s) (${formatCountsSummary(res.sectionCounts)}).`
          );
        }
      }
    } else {
      const buf = await file.arrayBuffer();
      const res = parseGstr2bExcelBuffer(buf);
      if (res.error) {
        setParseError(res.error);
        setLoadedSectionCounts(null);
      } else {
        setPortalInvoices(res.invoices);
        setLoadedSectionCounts(res.sectionCounts);
        if (showToast) {
          showToast(
            `Parsed ${res.invoices.length} GSTR-2B Excel record(s) (${formatCountsSummary(res.sectionCounts)}).`
          );
        }
      }
    }
    e.target.value = '';
  };

  const handleLoadSample2bFromBooks = () => {
    setParseError('');
    const sample = buildSampleGstr2bFromBooks(bills);
    const counts: Record<Gstr2bSection, number> = { B2B: 0, B2BA: 0, CDNR: 0, CDNRA: 0 };
    for (const inv of sample) counts[inv.section || 'B2B'] += 1;
    setPortalInvoices(sample);
    setLoadedSectionCounts(counts);
    setUploadedFileName('Sample_GSTR2B_B2B_B2BA_CDNR_CDNRA.json');
    if (showToast) {
      showToast(`Generated ${sample.length} sample GSTR-2B records (${formatCountsSummary(counts)}).`);
    }
  };

  const filteredBookBills = useMemo(() => {
    return bills.filter((b) => {
      if (approvedOnly) {
        const st = String(b.approvalStatus || 'Approved').toLowerCase();
        if (st !== 'approved') return false;
      }
      if (periodFilter !== 'ALL' && !periodFilter.startsWith('FY:')) {
        if (!String(b.billDate || '').startsWith(periodFilter)) return false;
      }
      return true;
    });
  }, [bills, approvedOnly, periodFilter]);

  const reconciliation = useMemo(() => {
    return reconcileBooksWithGstr2b(filteredBookBills, portalInvoices, toleranceRs, manualOverrides);
  }, [filteredBookBills, portalInvoices, toleranceRs, manualOverrides]);

  const vendorFollowUps = useMemo(() => {
    return groupVendorFollowUps(reconciliation.rows);
  }, [reconciliation.rows]);

  const filteredVendors = useMemo(() => {
    if (!vendorSearch.trim()) return vendorFollowUps;
    const q = vendorSearch.toLowerCase();
    return vendorFollowUps.filter(
      (v) =>
        v.supplierName.toLowerCase().includes(q) ||
        v.supplierGstin.toLowerCase().includes(q)
    );
  }, [vendorFollowUps, vendorSearch]);

  const activeVendor = useMemo(() => {
    return (
      filteredVendors.find((v) => v.vendorKey === selectedVendorKey) ||
      vendorFollowUps.find((v) => v.vendorKey === selectedVendorKey) ||
      filteredVendors[0] ||
      vendorFollowUps[0] ||
      null
    );
  }, [filteredVendors, vendorFollowUps, selectedVendorKey]);

  const handleCopyFollowUpMessage = async (vendorKey: string, text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedVendorKey(vendorKey);
      if (showToast) showToast('Follow-up message copied to clipboard.');
      window.setTimeout(() => {
        setCopiedVendorKey((prev) => (prev === vendorKey ? '' : prev));
      }, 2000);
    } catch {
      if (showToast) showToast('Could not copy automatically — please select and copy the message text.');
    }
  };

  const totalFollowUpRisk = useMemo(
    () => Number(vendorFollowUps.reduce((s, v) => s + v.itcAtRisk, 0).toFixed(2)),
    [vendorFollowUps]
  );

  const gstr3bWorking = useMemo(() => {
    return buildGstr3bTable4Working(reconciliation.rows, portalInvoices, filteredBookBills);
  }, [reconciliation.rows, portalInvoices, filteredBookBills]);

  const hsnSummaryRows = useMemo(() => {
    return buildHsnPurchaseSummary(filteredBookBills);
  }, [filteredBookBills]);

  const missingHsnCount = useMemo(
    () => hsnSummaryRows.filter((r) => r.hsnCode === 'UNSPECIFIED').length,
    [hsnSummaryRows]
  );

  const filteredHsnRows = useMemo(() => {
    return hsnSummaryRows.filter((r) => {
      if (hsnMissingOnly && r.hsnCode !== 'UNSPECIFIED') return false;
      if (hsnSearch.trim()) {
        const q = hsnSearch.toLowerCase();
        const hay = `${r.hsnCode} ${r.description} ${r.uqc} ${r.gstRate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [hsnSummaryRows, hsnMissingOnly, hsnSearch]);

  const hsnTotals = useMemo(() => {
    return filteredHsnRows.reduce(
      (acc, r) => ({
        taxable: Number((acc.taxable + r.taxableValue).toFixed(2)),
        igst: Number((acc.igst + r.igst).toFixed(2)),
        cgst: Number((acc.cgst + r.cgst).toFixed(2)),
        sgst: Number((acc.sgst + r.sgst).toFixed(2)),
        totalTax: Number((acc.totalTax + r.totalTax).toFixed(2)),
        totalVal: Number((acc.totalVal + r.invoiceValue).toFixed(2)),
      }),
      { taxable: 0, igst: 0, cgst: 0, sgst: 0, totalTax: 0, totalVal: 0 }
    );
  }, [filteredHsnRows]);

  const filteredRows = useMemo(() => {
    return reconciliation.rows.filter((r) => {
      if (sectionFilter !== 'ALL' && (r.section || 'B2B') !== sectionFilter) return false;
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${r.supplierName} ${r.supplierGstin} ${r.section || 'B2B'} ${
          r.bookInvoiceNo || ''
        } ${r.portalInvoiceNo || ''} ${r.originalRefNo || ''} ${r.matchReason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reconciliation.rows, sectionFilter, statusFilter, searchQuery]);

  const handleManualStatusToggle = (row: ReconciliationRow) => {
    const current = manualOverrides[row.id] || {};
    const nextStatus: ReconciliationStatus =
      row.status === 'MATCHED' ? 'IN_BOOKS_NOT_2B' : 'MATCHED';
    setManualOverrides({
      ...manualOverrides,
      [row.id]: {
        ...current,
        status: nextStatus,
      },
    });
  };

  const handleNoteChange = (rowId: string, note: string) => {
    const current = manualOverrides[rowId] || {};
    setManualOverrides({
      ...manualOverrides,
      [rowId]: {
        ...current,
        note,
      },
    });
  };

  const statusBadgeClass = (status: ReconciliationStatus) => {
    switch (status) {
      case 'MATCHED':
        return 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40';
      case 'AMOUNT_MISMATCH':
        return 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40';
      case 'DATE_MISMATCH':
        return 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/40';
      case 'INVOICE_NO_MISMATCH':
        return 'bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300 border-purple-300 dark:border-purple-500/40';
      case 'IN_BOOKS_NOT_2B':
        return 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/40';
      case 'IN_2B_NOT_BOOKS':
        return 'bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-500/40';
    }
  };

  const formatStatusLabel = (status: ReconciliationStatus) => {
    const found = RECON_STATUS_META.find((m) => m.code === status);
    return found ? found.label : status;
  };

  return (
    <div className="space-y-6">
      {/* Top Upload & Configuration Bar */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              GSTR-2B vs Purchase Register Reconciliation
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Client: <span className="text-indigo-700 dark:text-indigo-300 font-semibold">{clientDisplayName}</span> • Upload GST Portal GSTR-2B (.json or .xlsx) covering B2B, B2BA (Amended), CDNR &amp; CDNRA credit/debit notes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer flex items-center gap-2 shadow">
              <Upload className="w-4 h-4" />
              Upload GSTR-2B (JSON / Excel)
              <input
                type="file"
                accept=".json,.xlsx,.xls,.csv"
                onChange={handleUploadGstr2bFile}
                className="hidden"
              />
            </label>

            <button
              onClick={handleLoadSample2bFromBooks}
              disabled={bills.length === 0}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-300 dark:border-slate-700"
            >
              Simulate 2B from Current Books ({bills.length})
            </button>

            <button
              onClick={() => setGstr3bOpen(true)}
              disabled={reconciliation.rows.length === 0 && filteredBookBills.length === 0}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <FileSpreadsheet className="w-4 h-4" />
              3B &amp; HSN Working
            </button>

            <button
              onClick={() => {
                if (vendorFollowUps.length > 0 && !selectedVendorKey) {
                  setSelectedVendorKey(vendorFollowUps[0].vendorKey);
                }
                setFollowUpOpen(true);
              }}
              disabled={vendorFollowUps.length === 0}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <MessageSquare className="w-4 h-4" />
              Vendor Follow-Ups ({vendorFollowUps.length})
            </button>

            <button
              onClick={() =>
                exportReconciliationReportToExcel(
                  reconciliation.rows,
                  reconciliation.summary,
                  clientDisplayName,
                  `CASaarthiAI_GSTR2B_Reconciliation_${clientDisplayName.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`
                )
              }
              disabled={reconciliation.rows.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <Download className="w-4 h-4" />
              Export Multi-Sheet Report (.xlsx)
            </button>
          </div>
        </div>

        {parseError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/60 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
            <XCircle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {uploadedFileName && !parseError && (
          <div className="text-xs text-emerald-700 dark:text-emerald-400 flex flex-wrap items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Loaded <b>{portalInvoices.length}</b> portal record(s) from{' '}
              <span className="font-mono">{uploadedFileName}</span>
            </span>
            {loadedSectionCounts && (
              <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                {formatCountsSummary(loadedSectionCounts)}
              </span>
            )}
          </div>
        )}

        {/* Controls Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
              Amount Rounding Tolerance (₹)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={toleranceRs}
              onChange={(e) => setToleranceRs(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
              Period Filter (Month / FY)
            </label>
            <select
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
            >
              <option value="ALL">All Periods</option>
              <option value="FY:2026-27">FY 2026-27</option>
              <option value="FY:2025-26">FY 2025-26</option>
              <option value="FY:2024-25">FY 2024-25</option>
              <option value="2026-11">Nov 2026 (2026-11)</option>
              <option value="2026-10">Oct 2026 (2026-10)</option>
              <option value="2026-09">Sep 2026 (2026-09)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">Filter by Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
            >
              <option value="ALL">All Statuses ({reconciliation.rows.length})</option>
              {RECON_STATUS_META.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label} ({reconciliation.summary.countsByStatus[m.code]})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={approvedOnly}
                onChange={(e) => setApprovedOnly(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-indigo-600"
              />
              <span>Only Approved Books Bills</span>
            </label>
          </div>
        </div>
      </div>

      {/* Net ITC Summary Cards (with B2B / B2BA / CDNR / CDNRA breakdown) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-400">Net ITC as per Purchase Books</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono mt-1">
            ₹{reconciliation.summary.netItcBooks.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono mt-1">
            Gross: ₹{reconciliation.summary.totalItcBooks.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            {' · '}
            <span className="text-rose-700 dark:text-rose-300">
              CN: -₹{reconciliation.summary.creditNoteItcBooks.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-400">Net ITC as per GSTR-2B Portal</div>
          <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 font-mono mt-1">
            ₹{reconciliation.summary.netItc2b.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono mt-1">
            Gross: ₹{reconciliation.summary.totalItc2b.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            {' · '}
            <span className="text-rose-700 dark:text-rose-300">
              CN: -₹{reconciliation.summary.creditNoteItc2b.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-800/50">
          <div className="text-xs text-rose-700 dark:text-rose-300 font-semibold">ITC at Risk (Follow up with Vendors)</div>
          <div className="text-2xl font-bold text-rose-700 dark:text-rose-400 font-mono mt-1">
            ₹{reconciliation.summary.itcAtRisk.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-rose-700/90 dark:text-rose-300/80 mt-1">
            Missing in 2B + excess tax + unbooked 2B credit notes
          </div>
        </div>
      </div>

      {/* 4-Section Summary Strip (Click to filter B2B / B2BA / CDNR / CDNRA) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {SECTION_META.map((sec) => {
          const stats = reconciliation.summary.sectionBreakdown[sec.code];
          const isSelected = sectionFilter === sec.code;
          const isNote = isNoteSection(sec.code);
          return (
            <button
              key={sec.code}
              onClick={() => setSectionFilter(isSelected ? 'ALL' : sec.code)}
              className={`p-3 rounded-xl border text-left transition ${
                isSelected
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 dark:border-indigo-400'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">{sec.label}</span>
                <span className="text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300">{stats.count}</span>
              </div>
              <div
                className={`text-sm font-mono font-bold mt-1 ${
                  stats.netPortalTax < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                2B Net: {stats.netPortalTax < 0 ? '-' : ''}₹
                {Math.abs(stats.netPortalTax).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                {stats.matched} matched · {stats.mismatch} var · {stats.missingIn2b + stats.missingInBooks} open
                {isNote ? ' · CN reduces ITC' : ''}
              </div>
            </button>
          );
        })}
      </div>

      {/* 6 Status Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {RECON_STATUS_META.map((m) => {
          const count = reconciliation.summary.countsByStatus[m.code];
          const amount = reconciliation.summary.amountsByStatus[m.code];
          const isSelected = statusFilter === m.code;
          return (
            <button
              key={m.code}
              onClick={() => setStatusFilter(isSelected ? 'ALL' : m.code)}
              className={`p-3 rounded-xl border text-left transition ${
                isSelected
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 line-clamp-1">{m.label}</div>
              <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{count}</div>
              <div className="text-[10px] font-mono text-slate-600 dark:text-slate-400 mt-1">
                Value: ₹{amount.toLocaleString('en-IN')}
              </div>
            </button>
          );
        })}
      </div>

      {/* Side-by-Side Comparison Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Reconciliation Working Sheet ({filteredRows.length} rows)
            </div>
            {sectionFilter !== 'ALL' && (
              <button
                onClick={() => setSectionFilter('ALL')}
                className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 border border-indigo-300 dark:border-indigo-400/40 text-[11px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/30"
              >
                Section: {sectionFilter} ×
              </button>
            )}
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search supplier, GSTIN, inv/note/orig ref..."
            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs w-64"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300">
              <tr>
                <th className="py-2.5 px-3">Status &amp; Section</th>
                <th className="py-2.5 px-3">Supplier &amp; GSTIN</th>
                <th className="py-2.5 px-3">Ref No (Books vs 2B)</th>
                <th className="py-2.5 px-3">Date (Books vs 2B)</th>
                <th className="py-2.5 px-3">Taxable (Books vs 2B)</th>
                <th className="py-2.5 px-3">Tax / ITC (Books vs 2B)</th>
                <th className="py-2.5 px-3">Variance Details</th>
                <th className="py-2.5 px-3">Auditor Note &amp; Override</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-600 dark:text-slate-400">
                    No reconciliation rows match the current filter. Upload a GSTR-2B file or click &ldquo;Simulate 2B from Current Books&rdquo; above.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const sec = row.section || 'B2B';
                  const isCN = isNoteSection(sec) && row.noteType === 'C';
                  const secBadgeStyle =
                    sec === 'B2BA'
                      ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/35'
                      : sec === 'CDNR'
                      ? isCN
                        ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/35'
                        : 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/35'
                      : sec === 'CDNRA'
                      ? 'bg-fuchsia-50 dark:bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-500/35'
                      : 'bg-slate-100 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600/60';
                  return (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusBadgeClass(
                          row.status
                        )}`}
                      >
                        {formatStatusLabel(row.status)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${secBadgeStyle}`}
                        >
                          {sec}
                          {isNoteSection(sec) && row.noteType ? ` · ${row.noteType === 'C' ? 'CN' : 'DN'}` : ''}
                        </span>
                        {row.matchedViaOriginalNo && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-300 dark:border-sky-400/30 text-[10px] font-semibold">
                            Amended Match
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{row.supplierName}</div>
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">{row.supplierGstin}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="text-slate-800 dark:text-slate-200">B: {row.bookInvoiceNo || '—'}</div>
                      <div className="text-indigo-700 dark:text-indigo-300">2B: {row.portalInvoiceNo || '—'}</div>
                      {row.originalRefNo && (
                        <div className="text-[10px] text-sky-700 dark:text-sky-300/90">Orig: {row.originalRefNo}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="text-slate-800 dark:text-slate-200">B: {row.bookDate || '—'}</div>
                      <div className="text-indigo-700 dark:text-indigo-300">2B: {row.portalDate || '—'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="text-slate-800 dark:text-slate-200">
                        {isCN && row.bookTaxable > 0 ? '-' : ''}₹{row.bookTaxable.toLocaleString('en-IN')}
                      </div>
                      <div className={isCN ? 'text-rose-700 dark:text-rose-300' : 'text-indigo-700 dark:text-indigo-300'}>
                        {isCN && row.portalTaxable > 0 ? '-' : ''}₹{row.portalTaxable.toLocaleString('en-IN')}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className={isCN && row.bookTotalTax > 0 ? 'text-rose-800 dark:text-rose-200' : 'text-slate-800 dark:text-slate-200'}>
                        {isCN && row.bookTotalTax > 0 ? '-' : ''}₹{row.bookTotalTax.toLocaleString('en-IN')}
                      </div>
                      <div className={isCN && row.portalTotalTax > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-indigo-700 dark:text-indigo-300'}>
                        {isCN && row.portalTotalTax > 0 ? '-' : ''}₹{row.portalTotalTax.toLocaleString('en-IN')}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs">{row.matchReason}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={manualOverrides[row.id]?.note ?? row.note ?? ''}
                          onChange={(e) => handleNoteChange(row.id, e.target.value)}
                          placeholder="Add CA note..."
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-[11px] w-32"
                        />
                        <button
                          onClick={() => handleManualStatusToggle(row)}
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[10px] font-semibold shrink-0"
                          title="Toggle manual Match / Unmatch override"
                        >
                          {row.status === 'MATCHED' ? 'Unmatch' : 'Force Match'}
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor-Wise GSTR-2B Follow-Up Center Modal / Drawer */}
      {followUpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-sm p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Vendor-wise GSTR-2B Follow-Up Center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFollowUpOpen(false);
          }}
        >
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-white/95 dark:bg-slate-900/95">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  Vendor-Wise GSTR-2B Follow-Up Center
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {clientDisplayName} · <b className="text-slate-800 dark:text-slate-200">{vendorFollowUps.length}</b> supplier(s) · Total ITC at Risk:{' '}
                  <span className="text-rose-700 dark:text-rose-400 font-mono font-semibold">
                    ₹{totalFollowUpRisk.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    exportVendorFollowUpExcel(
                      vendorFollowUps,
                      clientDisplayName,
                      periodFilter === 'ALL' ? undefined : periodFilter
                    );
                    if (showToast) showToast(`Exported follow-up workbook for ${vendorFollowUps.length} vendor(s).`);
                  }}
                  disabled={vendorFollowUps.length === 0}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export All Vendors (.xlsx)
                </button>
                <button
                  onClick={() => setFollowUpOpen(false)}
                  aria-label="Close Vendor Follow-Up Center"
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body: Two-Pane Desktop Layout (Stacked on Mobile) */}
            {vendorFollowUps.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-400">
                No missing or mismatched invoices require vendor follow-up right now.
              </div>
            ) : (
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
                {/* Left Column: Supplier GSTIN List */}
                <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col max-h-60 lg:max-h-full">
                  <div className="p-3 border-b border-slate-200 dark:border-slate-800">
                    <input
                      type="text"
                      value={vendorSearch}
                      onChange={(e) => setVendorSearch(e.target.value)}
                      placeholder="Filter supplier name or GSTIN..."
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                    />
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/80">
                    {filteredVendors.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">No matching suppliers.</div>
                    ) : (
                      filteredVendors.map((v) => {
                        const isActive = activeVendor?.vendorKey === v.vendorKey;
                        return (
                          <button
                            key={v.vendorKey}
                            onClick={() => setSelectedVendorKey(v.vendorKey)}
                            className={`w-full text-left p-3 transition ${
                              isActive
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-l-2 border-indigo-500 dark:border-indigo-400'
                                : 'hover:bg-slate-100 dark:hover:bg-slate-800/50 border-l-2 border-transparent'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{v.supplierName}</div>
                                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                                  {v.supplierGstin || 'No GSTIN'}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="text-xs font-mono font-bold text-rose-700 dark:text-rose-400">
                                  ₹{v.itcAtRisk.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                </div>
                                <div className="text-[10px] text-slate-600 dark:text-slate-400">
                                  {v.totalIssues} item{v.totalIssues === 1 ? '' : 's'}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {v.missingIn2bCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-semibold">
                                  {v.missingIn2bCount} missing
                                </span>
                              )}
                              {v.amountMismatchCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                                  {v.amountMismatchCount} amt diff
                                </span>
                              )}
                              {v.dateMismatchCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 text-[10px] font-semibold">
                                  {v.dateMismatchCount} date
                                </span>
                              )}
                              {v.invoiceNoMismatchCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-500/15 text-purple-800 dark:text-purple-300 text-[10px] font-semibold">
                                  {v.invoiceNoMismatchCount} ref no
                                </span>
                              )}
                              {v.unbookedCreditNoteCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-500/15 text-orange-800 dark:text-orange-300 text-[10px] font-semibold">
                                  {v.unbookedCreditNoteCount} 2B CN
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Column: Selected Vendor Message, Contact, Links & Items */}
                {activeVendor && (() => {
                  const contact = vendorContacts[activeVendor.vendorKey] || {};
                  const periodLabel = periodFilter === 'ALL' ? undefined : periodFilter;
                  const msg = formatVendorFollowUpMessage(
                    activeVendor,
                    clientDisplayName,
                    followUpChannel,
                    periodLabel
                  );
                  const waUrl = buildWhatsAppShareUrl(contact.phone || '', msg.body);
                  const mailUrl = buildVendorMailtoUrl(contact.email || '', msg.subject, msg.body);
                  const isCopied = copiedVendorKey === activeVendor.vendorKey;

                  return (
                    <div className="lg:col-span-8 flex flex-col overflow-y-auto p-4 sm:p-5 space-y-4">
                      {/* Vendor Header */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">{activeVendor.supplierName}</div>
                          <div className="text-xs font-mono text-indigo-700 dark:text-indigo-300">
                            GSTIN: {activeVendor.supplierGstin || 'Not available'}
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            exportSingleVendorExcel(activeVendor, clientDisplayName, periodLabel);
                            if (showToast) showToast(`Downloaded discrepancy sheet for ${activeVendor.supplierName}.`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          Vendor Excel (.xlsx)
                        </button>
                      </div>

                      {/* Optional Contact Inputs for Direct Send */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                            Supplier WhatsApp No (optional, 10-digit)
                          </label>
                          <input
                            type="tel"
                            value={contact.phone || ''}
                            onChange={(e) =>
                              setVendorContacts((prev) => ({
                                ...prev,
                                [activeVendor.vendorKey]: { ...prev[activeVendor.vendorKey], phone: e.target.value },
                              }))
                            }
                            placeholder="e.g. 9876543210"
                            className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                            Supplier Accounts Email (optional)
                          </label>
                          <input
                            type="email"
                            value={contact.email || ''}
                            onChange={(e) =>
                              setVendorContacts((prev) => ({
                                ...prev,
                                [activeVendor.vendorKey]: { ...prev[activeVendor.vendorKey], email: e.target.value },
                              }))
                            }
                            placeholder="accounts@supplier.co.in"
                            className="w-full px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                          />
                        </div>
                      </div>

                      {/* Channel Tabs + Message Preview */}
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 overflow-hidden">
                        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/70">
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setFollowUpChannel('whatsapp')}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                                followUpChannel === 'whatsapp'
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              WhatsApp Format
                            </button>
                            <button
                              onClick={() => setFollowUpChannel('email')}
                              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                                followUpChannel === 'email'
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Email Format
                            </button>
                          </div>
                          <button
                            onClick={() =>
                              handleCopyFollowUpMessage(
                                activeVendor.vendorKey,
                                followUpChannel === 'email'
                                  ? `Subject: ${msg.subject}\n\n${msg.body}`
                                  : msg.body
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                                Copied!
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy Message
                              </>
                            )}
                          </button>
                        </div>

                        {followUpChannel === 'email' && (
                          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300">
                            <span className="text-slate-500">Subject: </span>
                            <span className="font-semibold">{msg.subject}</span>
                          </div>
                        )}

                        <pre className="p-3 text-xs text-slate-800 dark:text-slate-200 font-sans whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
                          {msg.body}
                        </pre>

                        <div className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-900/50">
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Send via WhatsApp
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                          <a
                            href={mailUrl}
                            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Open Email Draft
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                        </div>
                      </div>

                      {/* Affected Documents List */}
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          Affected Invoices &amp; Notes ({activeVendor.rows.length})
                        </div>
                        <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto">
                          {activeVendor.rows.map((r) => {
                            const ref =
                              r.bookInvoiceNo && r.bookInvoiceNo !== '-'
                                ? r.bookInvoiceNo
                                : r.portalInvoiceNo;
                            const dt = r.bookDate && r.bookDate !== '-' ? r.bookDate : r.portalDate;
                            const sec = r.section || 'B2B';
                            return (
                              <div key={r.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="min-w-0">
                                  <span className="font-mono font-semibold text-slate-900 dark:text-white">{ref}</span>
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-700 dark:text-slate-300">
                                    {sec}
                                    {r.noteType ? `·${r.noteType}` : ''}
                                  </span>
                                  <span className="ml-2 text-[11px] text-slate-600 dark:text-slate-400">{dt}</span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClass(
                                    r.status
                                  )}`}
                                >
                                  {formatStatusLabel(r.status)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GSTR-3B Table 4 ITC Working & HSN Summary Modal */}
      {gstr3bOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-sm p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="GSTR-3B Table 4 ITC Working and HSN Summary"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGstr3bOpen(false);
          }}
        >
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-white/95 dark:bg-slate-900/95">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
                  GSTR-3B Table 4 ITC Working &amp; HSN Summary
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  {clientDisplayName} · Period: <b className="text-slate-800 dark:text-slate-200">{periodFilter === 'ALL' ? 'All Periods' : periodFilter}</b> · Draft working paper (verify before filing)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    exportGstr3bAndHsnExcel(
                      gstr3bWorking,
                      hsnSummaryRows,
                      clientDisplayName,
                      periodFilter === 'ALL' ? undefined : periodFilter
                    );
                    if (showToast) showToast('Exported GSTR-3B Table 4 & HSN working paper (.xlsx).');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Working Paper (.xlsx)
                </button>
                <button
                  onClick={() => setGstr3bOpen(false)}
                  aria-label="Close GSTR-3B and HSN modal"
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sub-Tabs */}
            <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 bg-slate-50/70 dark:bg-slate-900/60">
              <button
                onClick={() => setGstr3bTab('table4')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  gstr3bTab === 'table4'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                Table 4 — ITC Working
              </button>
              <button
                onClick={() => setGstr3bTab('hsn')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                  gstr3bTab === 'hsn'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>HSN Summary ({hsnSummaryRows.length})</span>
                {missingHsnCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 text-[10px] font-mono">
                    {missingHsnCount} missing
                  </span>
                )}
              </button>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {gstr3bTab === 'table4' ? (
                <>
                  {/* 4 Key KPI Tiles */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">4(A)(5) All Other ITC</div>
                      <div className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                        ₹{gstr3bWorking.eligibleAllOther.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">4(B)(2) CN Reversals</div>
                      <div className="text-lg font-bold font-mono text-rose-700 dark:text-rose-300 mt-0.5">
                        -₹{gstr3bWorking.reversalsCreditNotes.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700/50">
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">4(C) Net ITC Available</div>
                      <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                        ₹{gstr3bWorking.netItcAvailable.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">Diff [4(C) − Books Net]</div>
                      <div
                        className={`text-lg font-bold font-mono mt-0.5 ${
                          Math.abs(gstr3bWorking.varianceVsBooks.total) <= 1
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {gstr3bWorking.varianceVsBooks.total < 0 ? '-' : ''}₹
                        {Math.abs(gstr3bWorking.varianceVsBooks.total).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>

                  {/* Table 4 Grid */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3">GSTR-3B Table 4 Row</th>
                          <th className="py-2.5 px-2 text-right">Docs</th>
                          <th className="py-2.5 px-3 text-right">IGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">CGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">SGST/UTGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">Cess (₹)</th>
                          <th className="py-2.5 px-3 text-right">Total (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {gstr3bWorking.rows.map((r) => {
                          const prefix = r.isDeduction && r.tax.total > 0 ? '-' : '';
                          const rowClass = r.isSummary
                            ? 'bg-emerald-50 dark:bg-emerald-950/35 font-bold text-emerald-800 dark:text-emerald-200'
                            : r.isDeduction
                            ? 'bg-rose-50 dark:bg-rose-950/15 text-rose-800 dark:text-rose-200'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200';
                          return (
                            <tr key={r.code} className={rowClass}>
                              <td className="py-2.5 px-3">
                                <div className={r.isSummary ? 'text-emerald-800 dark:text-emerald-200 font-bold' : 'text-slate-900 dark:text-white font-semibold'}>
                                  {r.label}
                                </div>
                                <div className="text-[10px] text-slate-600 dark:text-slate-400 font-normal mt-0.5">{r.description}</div>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono">{r.docCount}</td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {prefix}{r.tax.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {prefix}{r.tax.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {prefix}{r.tax.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {prefix}{r.tax.cess.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold">
                                {prefix}{r.tax.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Reconciliation Bridge Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-700/40">
                      <div className="text-amber-800 dark:text-amber-300 font-semibold">Pending in Books (Not in 2B — Hold)</div>
                      <div className="font-mono text-slate-900 dark:text-white font-bold mt-1">
                        ₹{gstr3bWorking.pendingBooksNotIn2b.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {gstr3bWorking.pendingBooksCount} bill(s) withheld from 4(A)(5)
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-700/40">
                      <div className="text-indigo-700 dark:text-indigo-300 font-semibold">Unbooked in GSTR-2B (Not in Books)</div>
                      <div className="font-mono text-slate-900 dark:text-white font-bold mt-1">
                        ₹{gstr3bWorking.unbookedPortalItc.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {gstr3bWorking.unbookedPortalCount} invoice(s) to verify &amp; record
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-slate-700 dark:text-slate-300 font-semibold">Net ITC as per Purchase Books</div>
                      <div className="font-mono text-slate-900 dark:text-white font-bold mt-1">
                        ₹{gstr3bWorking.booksNetItc.total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                        IGST ₹{gstr3bWorking.booksNetItc.igst.toLocaleString('en-IN')} · CGST ₹{gstr3bWorking.booksNetItc.cgst.toLocaleString('en-IN')} · SGST ₹{gstr3bWorking.booksNetItc.sgst.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* HSN Filter Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <input
                      type="text"
                      value={hsnSearch}
                      onChange={(e) => setHsnSearch(e.target.value)}
                      placeholder="Search HSN/SAC, item description, UQC, or GST rate..."
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs w-72"
                    />
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hsnMissingOnly}
                        onChange={(e) => setHsnMissingOnly(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-amber-500"
                      />
                      <span>Missing HSN only ({missingHsnCount})</span>
                    </label>
                  </div>

                  {/* HSN Summary Table */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3">HSN/SAC</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-2">UQC</th>
                          <th className="py-2.5 px-2 text-right">Rate</th>
                          <th className="py-2.5 px-2 text-right">Qty</th>
                          <th className="py-2.5 px-3 text-right">Taxable (₹)</th>
                          <th className="py-2.5 px-3 text-right">IGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">CGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">SGST (₹)</th>
                          <th className="py-2.5 px-3 text-right">Total Tax (₹)</th>
                          <th className="py-2.5 px-2 text-right">Docs</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredHsnRows.length === 0 ? (
                          <tr>
                            <td colSpan={11} className="py-8 text-center text-slate-600 dark:text-slate-400">
                              No HSN rows match the current filter.
                            </td>
                          </tr>
                        ) : (
                          filteredHsnRows.map((r) => (
                            <tr key={`${r.hsnCode}-${r.uqc}-${r.gstRate}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="py-2 px-3 font-mono font-semibold">
                                <span className={r.hsnCode === 'UNSPECIFIED' ? 'text-amber-800 dark:text-amber-300' : 'text-cyan-800 dark:text-cyan-300'}>
                                  {r.hsnCode}
                                </span>
                                {r.noteAdjusted && (
                                  <span className="ml-1 px-1 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[9px] font-bold">
                                    CN
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-xs truncate">{r.description || '—'}</td>
                              <td className="py-2 px-2 font-mono text-slate-700 dark:text-slate-300">{r.uqc}</td>
                              <td className="py-2 px-2 text-right font-mono text-slate-700 dark:text-slate-300">{r.gstRate}%</td>
                              <td className="py-2 px-2 text-right font-mono text-slate-800 dark:text-slate-200">
                                {r.totalQty.toLocaleString('en-IN')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-900 dark:text-white">
                                {r.taxableValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                                {r.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                                {r.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                                {r.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                {r.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2 px-2 text-right font-mono text-slate-600 dark:text-slate-400">{r.docCount}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {filteredHsnRows.length > 0 && (
                        <tfoot className="bg-slate-50 dark:bg-slate-800/80 font-bold text-slate-900 dark:text-white border-t border-slate-300 dark:border-slate-700">
                          <tr>
                            <td colSpan={5} className="py-2.5 px-3 text-right text-[11px] uppercase tracking-wide text-slate-700 dark:text-slate-300">
                              Totals ({filteredHsnRows.length} groups)
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {hsnTotals.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {hsnTotals.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {hsnTotals.cgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {hsnTotals.sgst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-300">
                              {hsnTotals.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Note: HSN totals are aggregated from your Purchase Register line items (Credit Notes marked <span className="text-rose-700 dark:text-rose-300 font-semibold">CN</span> are subtracted). Verify before GSTR-3B / GSTR-9 preparation.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. CLIENTS OVERVIEW, TEAM RBAC & DATA DELETION PANEL (PARTS 3, 4, 9.3)
// ============================================================================

export interface ClientsAndTeamPanelProps {
  clients: CAClientProfile[];
  activeClientId: string;
  onSelectClient: (clientId: string) => void;
  onSaveClient: (client: CAClientProfile) => Promise<void>;
  onDeleteClient?: (clientId: string) => Promise<void>;
  onDeleteClientData?: (clientId: string) => Promise<void>;
  onDeleteEntireAccountData?: () => Promise<void>;
  bills?: any[];
  activeClientBills?: any[];
  teamMembers: TeamMemberRecord[];
  onSaveTeamMember: (member: TeamMemberRecord) => Promise<void>;
  onRemoveTeamMember?: (memberId: string) => Promise<void>;
  onDeleteTeamMember?: (memberId: string) => Promise<void>;
  currentFirmRole: FirmRole;
  onChangeFirmRole: (role: FirmRole) => void;
  activePlanId?: SubscriptionPlanId;
  isSignedIn?: boolean;
  activatingPlanId?: SubscriptionPlanId | null;
  onSelectSubscriptionPlan?: (planId: SubscriptionPlanId) => void;
  onViewPricing?: () => void;
  showToast?: (msg: string) => void;
}

export const ClientsAndTeamPanel: React.FC<ClientsAndTeamPanelProps> = ({
  clients,
  activeClientId,
  onSelectClient,
  onSaveClient,
  onDeleteClient,
  onDeleteClientData,
  onDeleteEntireAccountData,
  bills,
  activeClientBills,
  teamMembers,
  onSaveTeamMember,
  onRemoveTeamMember,
  onDeleteTeamMember,
  currentFirmRole,
  onChangeFirmRole,
  activePlanId = 'starter',
  isSignedIn = false,
  activatingPlanId = null,
  onSelectSubscriptionPlan,
  onViewPricing,
  showToast,
}) => {
  const resolvedBills = activeClientBills || bills || [];
  const [editingClient, setEditingClient] = useState<CAClientProfile | null>(null);
  const [clientName, setClientName] = useState('');
  const [clientGstin, setClientGstin] = useState('');
  const [clientPan, setClientPan] = useState('');
  const [clientFy, setClientFy] = useState('2026-27');
  const [clientNotes, setClientNotes] = useState('');

  // Team invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<FirmRole>('Staff');

  // Delete confirmation state
  const [confirmDeleteClient, setConfirmDeleteClient] = useState<string | null>(null);
  const [showClientLimitGate, setShowClientLimitGate] = useState(false);

  const canAddMoreClients = canCreateAdditionalClient(activePlanId, clients.length);
  const hasTeamRbac = hasPlanEntitlement(activePlanId, 'teamRbac');
  const maxClientsForPlan = SUBSCRIPTION_PLANS[activePlanId].maxClients;

  const startNewClient = () => {
    if (!canAddMoreClients) {
      setShowClientLimitGate(true);
      if (showToast) {
        showToast(
          `Your ${SUBSCRIPTION_PLANS[activePlanId].name} plan allows up to ${maxClientsForPlan} client workspace${maxClientsForPlan === 1 ? '' : 's'}. Activate the ₹0 Launch Offer to add more.`
        );
      }
      return;
    }
    setShowClientLimitGate(false);
    setEditingClient({
      id: `client_${Date.now()}`,
      name: '',
      gstin: '',
      pan: '',
      financialYear: '2026-27',
      notes: '',
      archived: false,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    });
    setClientName('');
    setClientGstin('');
    setClientPan('');
    setClientFy('2026-27');
    setClientNotes('');
  };

  const startEditClient = (c: CAClientProfile) => {
    setEditingClient(c);
    setClientName(c.name);
    setClientGstin(c.gstin);
    setClientPan(c.pan);
    setClientFy(c.financialYear);
    setClientNotes(c.notes);
  };

  const handleSaveClientForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient || !clientName.trim()) return;
    const updated: CAClientProfile = {
      ...editingClient,
      name: clientName.trim(),
      gstin: clientGstin.trim().toUpperCase(),
      pan: clientPan.trim().toUpperCase(),
      financialYear: clientFy.trim() || '2026-27',
      notes: clientNotes.trim(),
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    await onSaveClient(updated);
    setEditingClient(null);
    if (showToast) showToast(`Saved client "${updated.name}".`);
  };

  const handleToggleArchiveClient = async (c: CAClientProfile) => {
    await onSaveClient({
      ...c,
      archived: !c.archived,
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    });
  };

  const handleInviteTeamMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    const member: TeamMemberRecord = {
      id: `member_${Date.now()}`,
      email: inviteEmail.trim().toLowerCase(),
      name: inviteName.trim() || inviteEmail.split('@')[0],
      role: inviteRole,
      assignedClientIds: [activeClientId],
      status: 'Active',
      invitedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    await onSaveTeamMember(member);
    setInviteEmail('');
    setInviteName('');
    if (showToast) showToast(`Invited ${member.email} as ${member.role}.`);
  };

  // Active client metrics
  const activeMetrics = useMemo(() => {
    const billCount = resolvedBills.length;
    const totalTaxable = resolvedBills.reduce((s, b) => s + (Number(b.subtotal) || 0), 0);
    const totalGst = resolvedBills.reduce((s, b) => s + (Number(b.taxAmount) || 0), 0);
    const pendingReviewCount = resolvedBills.filter(
      (b) =>
        b.approvalStatus === 'Pending Review' ||
        b.approvalStatus === 'pending_review' ||
        b.needsReview
    ).length;
    return { billCount, totalTaxable, totalGst, pendingReviewCount };
  }, [resolvedBills]);

  const isOwnerRole = currentFirmRole === 'Owner/CA' || currentFirmRole === 'owner';

  return (
    <div className="space-y-6">
      {/* Section 1: Clients Overview & Workspace Switcher (Part 3) */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Client-Wise CA Firm Workspaces
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              All scanning, master sheets, GSTR-2B reconciliation, and Tally XML exports are isolated per selected client.
            </p>
          </div>
          <button
            onClick={startNewClient}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              canAddMoreClients
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                : 'bg-indigo-50 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-500/40 text-indigo-800 dark:text-indigo-200'
            }`}
          >
            {canAddMoreClients ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
            Add New Client ({clients.length}/{maxClientsForPlan})
          </button>
        </div>

        {showClientLimitGate && !canAddMoreClients && (
          <PlanGateCard
            compact
            featureTitle={`Multi-Client GSTIN Workspaces (${clients.length}/${maxClientsForPlan} used)`}
            featureDescription={`Your ${SUBSCRIPTION_PLANS[activePlanId].name} plan is limited to ${maxClientsForPlan} client workspace${maxClientsForPlan === 1 ? '' : 's'}. Upgrade to add separate GSTIN profiles, isolated bills, and GSTR-2B sheets per client.`}
            requiredPlanId={activePlanId === 'starter' ? 'pro' : 'enterprise'}
            activePlanId={activePlanId}
            isSignedIn={isSignedIn}
            isActivating={activatingPlanId === (activePlanId === 'starter' ? 'pro' : 'enterprise')}
            onSelectPlan={(planId) => {
              if (onSelectSubscriptionPlan) onSelectSubscriptionPlan(planId);
            }}
            onViewPricing={onViewPricing}
          />
        )}

        {/* Add/Edit Client Form */}
        {editingClient && (
          <form
            onSubmit={handleSaveClientForm}
            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-indigo-300 dark:border-indigo-500/40 space-y-3"
          >
            <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
              {clients.some((c) => c.id === editingClient.id) ? 'Edit Client Profile' : 'Create New Client Workspace'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">Client Legal / Trade Name *</label>
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                  placeholder="e.g. Apex Manufacturing Pvt Ltd"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">Client GSTIN (15-char)</label>
                <input
                  type="text"
                  maxLength={15}
                  value={clientGstin}
                  onChange={(e) => setClientGstin(e.target.value.toUpperCase())}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono"
                  placeholder="27AABCU9603R1ZM"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">PAN (10-char)</label>
                <input
                  type="text"
                  maxLength={10}
                  value={clientPan}
                  onChange={(e) => setClientPan(e.target.value.toUpperCase())}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-mono"
                  placeholder="AABCU9603R"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">Financial Year</label>
                <select
                  value={clientFy}
                  onChange={(e) => setClientFy(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                >
                  <option value="2026-27">2026-27</option>
                  <option value="2025-26">2025-26</option>
                  <option value="2024-25">2024-25</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">Audit &amp; Filing Notes</label>
              <input
                type="text"
                value={clientNotes}
                onChange={(e) => setClientNotes(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
                placeholder="Monthly GSTR-3B filer, TallyPrime books maintained..."
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                Save Client
              </button>
            </div>
          </form>
        )}

        {/* Clients Overview Table */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300">
              <tr>
                <th className="py-2.5 px-3">Client Name</th>
                <th className="py-2.5 px-3">GSTIN / PAN</th>
                <th className="py-2.5 px-3">FY</th>
                <th className="py-2.5 px-3">Active Workspace Metrics</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-3 text-center text-slate-600 dark:text-slate-400">
                    No client workspaces saved. Click &quot;+ New Client&quot; above to create one.
                  </td>
                </tr>
              ) : (
                clients.map((c) => {
                const isSelected = c.id === activeClientId;
                return (
                  <tr
                    key={c.id}
                    className={`${isSelected ? 'bg-indigo-50 dark:bg-indigo-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'} ${
                      c.archived ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{c.name}</span>
                        {isSelected && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                            Active Client
                          </span>
                        )}
                        {c.archived && (
                          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px]">
                            Archived
                          </span>
                        )}
                      </div>
                      {c.notes && <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{c.notes}</div>}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                      <div>GSTIN: {c.gstin || 'Unregistered'}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">PAN: {c.pan || '—'}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">{c.financialYear}</td>
                    <td className="py-3 px-3">
                      {isSelected ? (
                        <div className="flex flex-wrap items-center gap-3 text-[11px]">
                          <span className="text-slate-800 dark:text-slate-200">
                            Bills: <b>{activeMetrics.billCount}</b>
                          </span>
                          <span className="text-slate-800 dark:text-slate-200 font-mono">
                            Taxable: <b>₹{activeMetrics.totalTaxable.toLocaleString('en-IN')}</b>
                          </span>
                          <span className="text-indigo-700 dark:text-indigo-300 font-mono">
                            GST: <b>₹{activeMetrics.totalGst.toLocaleString('en-IN')}</b>
                          </span>
                          <span className="text-amber-800 dark:text-amber-300">
                            Pending Review: <b>{activeMetrics.pendingReviewCount}</b>
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-600 dark:text-slate-400">
                          Switch to client to view live Firestore totals
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!isSelected && (
                          <button
                            onClick={() => onSelectClient(c.id)}
                            className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold"
                          >
                            Switch
                          </button>
                        )}
                        <button
                          onClick={() => startEditClient(c)}
                          className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                          title="Edit client"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleToggleArchiveClient(c)}
                          className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300"
                          title={c.archived ? 'Unarchive client' : 'Archive client'}
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        {(onDeleteClient || onDeleteClientData) && c.id !== 'client_default' && (
                          <button
                            onClick={() => {
                              const fn = onDeleteClient || onDeleteClientData;
                              if (fn) fn(c.id);
                            }}
                            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-400"
                            title="Delete client workspace"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Team Access & Role-Based Approval Workflow (Part 4) */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Team Access &amp; Approval Workflow (RBAC)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Roles: <b>Owner/CA</b> (full access), <b>Reviewer</b> (can approve/reject bills), <b>Staff</b> (upload &amp; submit only). Enforced in UI and <code className="text-indigo-700 dark:text-indigo-300">firestore.rules</code>.
            </p>
          </div>

          {hasTeamRbac && (
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700">
              <span className="text-xs text-slate-700 dark:text-slate-300">Active Role Mode:</span>
              <select
                value={currentFirmRole}
                onChange={(e) => onChangeFirmRole(e.target.value as FirmRole)}
                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-bold px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
              >
                <option value="Owner/CA">Owner/CA</option>
                <option value="Reviewer">Reviewer</option>
                <option value="Staff">Staff (Upload-Only)</option>
              </select>
            </div>
          )}
        </div>

        {!hasTeamRbac ? (
          <PlanGateCard
            compact
            featureTitle="Team Access RBAC & Approval Workflows"
            featureDescription="Invite articles, staff, and reviewers with role-based permissions (Owner/CA, Reviewer, Staff) and maker-checker bill approvals enforced by Firestore rules."
            requiredPlanId="enterprise"
            activePlanId={activePlanId}
            isSignedIn={isSignedIn}
            isActivating={activatingPlanId === 'enterprise'}
            onSelectPlan={(planId) => {
              if (onSelectSubscriptionPlan) onSelectSubscriptionPlan(planId);
            }}
            onViewPricing={onViewPricing}
          />
        ) : (
          isOwnerRole && (
          <form
            onSubmit={handleInviteTeamMember}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700"
          >
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@cafirm.in (Google Email)"
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
            />
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Staff / Article / CA Name"
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as FirmRole)}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
            >
              <option value="Staff">Staff (Upload &amp; Submit)</option>
              <option value="Reviewer">Reviewer (Approve / Reject)</option>
              <option value="Owner/CA">Owner / Partner CA</option>
            </select>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Invite Team Member
            </button>
          </form>
        ))}

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <tr>
                <th className="py-2 px-3">Name &amp; Google Email</th>
                <th className="py-2 px-3">Firm Role</th>
                <th className="py-2 px-3">Permissions</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {teamMembers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-slate-600 dark:text-slate-400">
                    No additional team members invited yet. Use the form above to invite articles, staff, or reviewers by Google email.
                  </td>
                </tr>
              ) : (
                teamMembers.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{m.name}</div>
                      <div className="text-slate-600 dark:text-slate-400 font-mono text-[11px]">{m.email}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-500/40 text-[11px] font-semibold">
                        {m.role}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                      {m.role === 'Staff' || m.role === 'staff'
                        ? 'Can upload & submit Draft / Pending Review bills'
                        : 'Can upload, edit, and Approve / Reject bills'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {isOwnerRole && (onRemoveTeamMember || onDeleteTeamMember) && (
                        <button
                          onClick={() => {
                            const fn = onRemoveTeamMember || onDeleteTeamMember;
                            if (fn) fn(m.id);
                          }}
                          className="text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 text-xs font-semibold"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 3: Delete Client Workspace Controls */}
      {(onDeleteClient || onDeleteClientData) && (
        <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 space-y-3">
          <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Client Workspace Deletion Control
          </h3>
          <p className="text-xs text-slate-700 dark:text-slate-300">
            Permanently delete a client workspace and its bills from Firestore, or use the Accuracy &amp; API tab to purge your entire account data.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {confirmDeleteClient === activeClientId ? (
              <div className="flex items-center gap-2 bg-rose-100 dark:bg-rose-950/60 px-3 py-1.5 rounded-xl border border-rose-400 dark:border-rose-600">
                <span className="text-xs text-rose-800 dark:text-rose-200">Delete all bills &amp; records in active client?</span>
                <button
                  onClick={async () => {
                    const fn = onDeleteClient || onDeleteClientData;
                    if (fn) await fn(activeClientId);
                    setConfirmDeleteClient(null);
                  }}
                  className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-bold"
                >
                  Confirm Delete Client
                </button>
                <button
                  onClick={() => setConfirmDeleteClient(null)}
                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDeleteClient(activeClientId)}
                className="px-3.5 py-2 rounded-xl bg-rose-100 dark:bg-rose-900/50 hover:bg-rose-200 dark:hover:bg-rose-800/70 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-semibold"
              >
                Delete Active Client Data
              </button>
            )}

            {onDeleteEntireAccountData && (
              <button
                onClick={() => onDeleteEntireAccountData()}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-100 dark:hover:bg-rose-950 border border-rose-300 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-semibold"
              >
                Delete All My Account Data
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. ACCURACY TEST, PUBLIC API v1 KEYS & DELETE MY DATA PANEL (PARTS 5.5, 6, 9.3)
// ============================================================================

export interface AccuracyAndApiPanelProps {
  bills: any[];
  apiKeys: UserApiKeyRecord[];
  isLoggedIn?: boolean;
  onGenerateApiKey?: (name: string) => Promise<{ rawKey: string; record: UserApiKeyRecord } | null>;
  onCreateApiKey?: (name: string) => Promise<{ rawKey: string; record: UserApiKeyRecord }>;
  onRevokeApiKey: (keyId: string, keyHash?: string) => Promise<void>;
  onDeleteAllUserData?: () => Promise<AccountDataDeletionResult | void>;
  onNavigateToApiDocs?: () => void;
  activePlanId?: SubscriptionPlanId;
  activatingPlanId?: SubscriptionPlanId | null;
  onSelectSubscriptionPlan?: (planId: SubscriptionPlanId) => void;
  onViewPricing?: () => void;
  showToast?: (msg: string) => void;
}

export const AccuracyAndApiPanel: React.FC<AccuracyAndApiPanelProps> = ({
  bills,
  apiKeys,
  isLoggedIn = false,
  onGenerateApiKey,
  onCreateApiKey,
  onRevokeApiKey,
  onDeleteAllUserData,
  onNavigateToApiDocs,
  activePlanId = 'starter',
  activatingPlanId = null,
  onSelectSubscriptionPlan,
  onViewPricing,
  showToast,
}) => {
  const hasApiKeysAccess = hasPlanEntitlement(activePlanId, 'apiKeysAccess');
  const [groundTruthRows, setGroundTruthRows] = useState<AccuracyGroundTruthRow[]>([]);
  const [comparisonMode, setComparisonMode] = useState<AccuracyComparisonMode>('original_ocr');
  const [gtError, setGtError] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [justCreatedRawKey, setJustCreatedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [isDeletingAccountData, setIsDeletingAccountData] = useState(false);
  const [deletionFeedback, setDeletionFeedback] = useState<{
    status: 'completed' | 'partial_failure' | 'failed';
    message: string;
    retryable: boolean;
  } | null>(null);

  const handleUploadGroundTruth = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGtError('');
    const buf = await file.arrayBuffer();
    const parsed = parseGroundTruthExcel(buf);
    if (parsed.error) {
      setGtError(parsed.error);
    } else {
      setGroundTruthRows(parsed.rows);
      if (showToast) showToast(`Loaded ${parsed.rows.length} ground-truth rows.`);
    }
    e.target.value = '';
  };

  const handleLoadGroundTruthFromCurrentBills = () => {
    setGtError('');
    const rows: AccuracyGroundTruthRow[] = bills.map((b) => ({
      fileName: b.fileName || '',
      invoiceNumber: b.invoiceNumber || '',
      billDate: b.billDate || '',
      sellerGstin: b.sellerGstin || '',
      subtotal: Number(b.subtotal) || 0,
      taxAmount: Number(b.taxAmount) || 0,
      grandTotal: Number(b.grandTotal) || 0,
    }));
    setGroundTruthRows(rows);
  };

  const handleDownloadGroundTruthTemplate = () => {
    const sampleRows =
      bills.length > 0
        ? bills.map((b) => ({
            FileName: b.fileName || 'sample.pdf',
            InvoiceNumber: b.invoiceNumber || '',
            BillDate: b.billDate || '',
            SellerGSTIN: b.sellerGstin || '',
            TaxableValue: Number(b.subtotal) || 0,
            TaxAmount: Number(b.taxAmount) || 0,
            GrandTotal: Number(b.grandTotal) || 0,
          }))
        : [
            {
              FileName: 'invoice_01.pdf',
              InvoiceNumber: 'INV-2026-001',
              BillDate: '2026-10-15',
              SellerGSTIN: '27AABCU9603R1ZM',
              TaxableValue: 10000,
              TaxAmount: 1800,
              GrandTotal: 11800,
            },
          ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'GroundTruth');
    XLSX.writeFile(wb, 'CASaarthiAI_GroundTruth_Template.xlsx');
  };

  const originalOcrReport = useMemo<AccuracyEvaluationResult>(() => {
    return evaluateExtractionAccuracy(groundTruthRows, bills, 'original_ocr');
  }, [groundTruthRows, bills]);

  const reviewedMasterReport = useMemo<AccuracyEvaluationResult>(() => {
    return evaluateExtractionAccuracy(groundTruthRows, bills, 'reviewed_master');
  }, [groundTruthRows, bills]);

  const activeReport =
    comparisonMode === 'original_ocr' ? originalOcrReport : reviewedMasterReport;

  const formatScore = (val: number | null) => (val === null ? 'N/A' : `${val}%`);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    const creator = onGenerateApiKey || onCreateApiKey;
    if (!creator) return;
    const res = await creator(newKeyName.trim());
    if (res && res.rawKey) {
      setJustCreatedRawKey(res.rawKey);
      setNewKeyName('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Part 5.5: Internal Ground-Truth Accuracy Benchmark Page */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Target className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Internal Field-Level Extraction Accuracy Benchmark (Part 5.5)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Upload a ground-truth spreadsheet (.xlsx/.xls/.csv) to evaluate 6 header fields (Invoice No, Date, Seller GSTIN, Taxable, Tax, Grand Total) using normalized invoice-number matching and ±₹1 monetary tolerance. Separate Original OCR Snapshot (pre-edit) scores from Saved / Reviewed Master Sheet (post-edit) scores.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleDownloadGroundTruthTemplate}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-300 dark:border-slate-700"
            >
              Download Ground-Truth Template (.xlsx)
            </button>
            <label className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              Upload Ground-Truth Excel
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleUploadGroundTruth}
                className="hidden"
              />
            </label>
            {bills.length > 0 && (
              <button
                onClick={handleLoadGroundTruthFromCurrentBills}
                title="Loads current saved Master Sheet values as baseline (not independent pre-edit OCR ground truth)"
                className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-slate-300 dark:border-slate-700"
              >
                Use Current Master Sheet as Baseline ({bills.length})
              </button>
            )}
            <button
              onClick={() =>
                exportAccuracyReportToExcel({
                  originalOcrReport,
                  reviewedMasterReport,
                })
              }
              disabled={groundTruthRows.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export Accuracy Report (.xlsx)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-700 p-1">
            <button
              type="button"
              onClick={() => setComparisonMode('original_ocr')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                comparisonMode === 'original_ocr'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Original OCR Snapshot (Pre-Edit)
            </button>
            <button
              type="button"
              onClick={() => setComparisonMode('reviewed_master')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                comparisonMode === 'reviewed_master'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Saved / Reviewed Master Sheet (Post-Edit)
            </button>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            Historical records saved before raw OCR snapshot capture are marked unavailable in Original OCR mode and excluded from its score denominator.
          </p>
        </div>

        {gtError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs">
            {gtError}
          </div>
        )}

        {groundTruthRows.length > 0 && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  comparisonMode === 'original_ocr'
                    ? 'bg-indigo-50 dark:bg-indigo-950/25 border-indigo-400 dark:border-indigo-500/60'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-300 dark:border-slate-700'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-indigo-800 dark:text-indigo-200">
                      Original OCR Extraction (Pre-Edit Snapshot)
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Evaluated: {originalOcrReport.summary.evaluatedCount}/
                      {originalOcrReport.summary.totalGroundTruthRows} • Unavailable:{' '}
                      {originalOcrReport.summary.unavailableCount} • Bill Not Found:{' '}
                      {originalOcrReport.summary.unmatchedCount}
                    </p>
                  </div>
                  <div className="text-xl font-bold text-indigo-700 dark:text-indigo-300 font-mono">
                    {formatScore(originalOcrReport.fieldAccuracy.overall)}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'Invoice No', val: originalOcrReport.fieldAccuracy.invoiceNumber },
                    { label: 'Invoice Date', val: originalOcrReport.fieldAccuracy.billDate },
                    { label: 'Seller GSTIN', val: originalOcrReport.fieldAccuracy.sellerGstin },
                    { label: 'Taxable Value', val: originalOcrReport.fieldAccuracy.subtotal },
                    { label: 'Tax Amount', val: originalOcrReport.fieldAccuracy.taxAmount },
                    { label: 'Grand Total', val: originalOcrReport.fieldAccuracy.grandTotal },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80"
                    >
                      <div className="text-[10px] text-slate-600 dark:text-slate-400">{m.label}</div>
                      <div className="text-sm font-bold text-indigo-700 dark:text-indigo-300 font-mono mt-0.5">
                        {formatScore(m.val)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={`p-4 rounded-xl border space-y-3 ${
                  comparisonMode === 'reviewed_master'
                    ? 'bg-amber-50 dark:bg-amber-950/20 border-amber-400 dark:border-amber-500/60'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-300 dark:border-slate-700'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Saved / Reviewed Master Sheet (Post-Edit)
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Includes manual edits • Evaluated: {reviewedMasterReport.summary.evaluatedCount}/
                      {reviewedMasterReport.summary.totalGroundTruthRows} • Bill Not Found:{' '}
                      {reviewedMasterReport.summary.unmatchedCount}
                    </p>
                  </div>
                  <div className="text-xl font-bold text-amber-800 dark:text-amber-300 font-mono">
                    {formatScore(reviewedMasterReport.fieldAccuracy.overall)}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'Invoice No', val: reviewedMasterReport.fieldAccuracy.invoiceNumber },
                    { label: 'Invoice Date', val: reviewedMasterReport.fieldAccuracy.billDate },
                    { label: 'Seller GSTIN', val: reviewedMasterReport.fieldAccuracy.sellerGstin },
                    { label: 'Taxable Value', val: reviewedMasterReport.fieldAccuracy.subtotal },
                    { label: 'Tax Amount', val: reviewedMasterReport.fieldAccuracy.taxAmount },
                    { label: 'Grand Total', val: reviewedMasterReport.fieldAccuracy.grandTotal },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80"
                    >
                      <div className="text-[10px] text-slate-600 dark:text-slate-400">{m.label}</div>
                      <div className="text-sm font-bold text-amber-800 dark:text-amber-300 font-mono mt-0.5">
                        {formatScore(m.val)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Showing:{' '}
                  {comparisonMode === 'original_ocr'
                    ? 'Original OCR Snapshot (Pre-Edit Extraction)'
                    : 'Saved / Reviewed Master Sheet (Post-Edit)'}
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  Export includes separate sheets for both Original OCR and Reviewed Master Sheet results.
                </span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  <tr>
                    <th className="py-2 px-3">File / Invoice</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Inv No Match</th>
                    <th className="py-2 px-3">Date Match</th>
                    <th className="py-2 px-3">GSTIN Match</th>
                    <th className="py-2 px-3">Taxable Match</th>
                    <th className="py-2 px-3">Tax Match</th>
                    <th className="py-2 px-3">Total Match</th>
                    <th className="py-2 px-3">Row Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {activeReport.rows.map((r, i) => {
                    const isUnavailable = r.comparisonStatus === 'snapshot_unavailable';
                    const isNotFound = r.comparisonStatus === 'bill_not_found';
                    const renderFieldCell = (field: {
                      expected: string | number;
                      actual: string | number | null;
                      match: boolean;
                    }) => {
                      if (isUnavailable) return <span className="text-slate-500">—</span>;
                      if (isNotFound) return <span className="text-rose-700 dark:text-rose-400">Not found</span>;
                      return field.match ? '✅' : `❌ (${field.actual ?? ''})`;
                    };

                    return (
                      <tr key={i} className={isUnavailable ? 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400' : ''}>
                        <td className="py-2 px-3 font-mono text-slate-900 dark:text-white">
                          {r.fileName} ({r.fields.invoiceNumber.expected})
                        </td>
                        <td className="py-2 px-3 text-[11px]">
                          {isUnavailable ? (
                            <span className="text-amber-800 dark:text-amber-300 font-medium">
                              Unavailable — no raw OCR snapshot
                            </span>
                          ) : isNotFound ? (
                            <span className="text-rose-700 dark:text-rose-300 font-medium">Bill Not Found</span>
                          ) : r.comparisonMode === 'original_ocr' ? (
                            <span className="text-indigo-700 dark:text-indigo-300">
                              {r.snapshotSource === 'cloud_ocr' ? 'Cloud OCR' : 'Local Fallback'}
                            </span>
                          ) : (
                            <span className="text-slate-700 dark:text-slate-300">Master Sheet</span>
                          )}
                        </td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.invoiceNumber)}</td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.billDate)}</td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.sellerGstin)}</td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.subtotal)}</td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.taxAmount)}</td>
                        <td className="py-2 px-3">{renderFieldCell(r.fields.grandTotal)}</td>
                        <td className="py-2 px-3 font-bold font-mono text-indigo-700 dark:text-indigo-300">
                          {isUnavailable || r.rowScorePercent === null
                            ? 'N/A'
                            : `${r.rowScorePercent}%`}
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

      {/* Part 6: Public API Keys Settings (SHA-256 Hashed Keys) */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Key className="w-5 h-5 text-amber-700 dark:text-amber-400" />
              Developer API Keys — <code className="text-indigo-700 dark:text-indigo-300">POST /api/v1/extract</code>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Generate per-user API keys for programmatic invoice extraction. Only the SHA-256 hash (<code className="text-slate-700 dark:text-slate-300">keyHash</code>) is stored in Firestore.
            </p>
          </div>
          {onNavigateToApiDocs && (
            <button
              onClick={onNavigateToApiDocs}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-slate-300 dark:border-slate-700 flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              View Interactive API Documentation
            </button>
          )}
        </div>

        {!hasApiKeysAccess ? (
          <PlanGateCard
            compact
            featureTitle="Developer REST API Keys (POST /api/v1/extract)"
            featureDescription="Generate SHA-256 hashed API keys for automated ERP/Tally connectors with 30 req/min rate limits and 15 MB payloads. Requires Firm / Enterprise."
            requiredPlanId="enterprise"
            activePlanId={activePlanId}
            isSignedIn={isLoggedIn}
            isActivating={activatingPlanId === 'enterprise'}
            onSelectPlan={(planId) => {
              if (onSelectSubscriptionPlan) onSelectSubscriptionPlan(planId);
            }}
            onViewPricing={onViewPricing}
          />
        ) : (
          <form onSubmit={handleCreateKey} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Key label (e.g. Tally Connector Script, ERP Webhook)"
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs w-72"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Generate New API Key
            </button>
          </form>
        )}

        {justCreatedRawKey && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-600/60 space-y-2">
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              Copy your new API key now — for security, only its SHA-256 hash is stored and it will not be shown again:
            </div>
            <div className="flex items-center gap-2">
              <code className="px-3 py-1.5 rounded bg-slate-100 dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 font-mono text-xs select-all">
                {justCreatedRawKey}
              </code>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(justCreatedRawKey);
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 2000);
                }}
                className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedKey ? 'Copied!' : 'Copy Key'}
              </button>
              <button
                onClick={() => setJustCreatedRawKey(null)}
                className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white ml-2"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <tr>
                <th className="py-2 px-3">Key Name</th>
                <th className="py-2 px-3">Prefix</th>
                <th className="py-2 px-3">SHA-256 Hash (First 16 chars)</th>
                <th className="py-2 px-3">Created</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-600 dark:text-slate-400">
                    No API keys generated yet.
                  </td>
                </tr>
              ) : (
                apiKeys.map((k) => {
                  const isActive = !k.revoked && k.status !== 'revoked';
                  return (
                    <tr key={k.id}>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{k.name || k.label}</td>
                      <td className="py-2.5 px-3 font-mono text-indigo-700 dark:text-indigo-300">{k.keyPrefix}...</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">{k.keyHash.slice(0, 16)}…</td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{k.createdAt.slice(0, 10)}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            isActive
                              ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isActive ? 'active' : 'revoked'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {isActive && (
                          <button
                            onClick={() => onRevokeApiKey(k.id, k.keyHash)}
                            className="text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 font-semibold"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Part 9.3: Self-Service Account Data Deletion ("Delete my data") */}
      {onDeleteAllUserData && (
        <div className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 space-y-3">
          <h3 className="text-sm font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <Trash2 className="w-4 h-4" />
            Delete My Data — Self-Service Account Purge (Part 9.3)
          </h3>
          <p className="text-xs text-slate-700 dark:text-slate-300">
            Permanently delete all clients, scanned invoices, documents, team records, API keys, and cached workspace settings stored under your account in Firestore and local browser storage. This deletes your application data only; your Google Sign-In authentication account remains intact.
          </p>
          {deletionFeedback && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs ${
                deletionFeedback.status === 'completed'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200'
                  : deletionFeedback.status === 'partial_failure'
                  ? 'bg-amber-100 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/70 text-amber-900 dark:text-amber-200'
                  : 'bg-rose-100 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700/70 text-rose-800 dark:text-rose-200'
              }`}
            >
              {deletionFeedback.message}
            </div>
          )}
          <div>
            {confirmDeleteAccount ? (
              <div className="inline-flex flex-wrap items-center gap-2 bg-rose-100 dark:bg-rose-950/60 px-3 py-2 rounded-xl border border-rose-400 dark:border-rose-600">
                <span className="text-xs text-rose-800 dark:text-rose-200 font-semibold">
                  Are you sure? This will permanently erase all your workspaces, bills, documents, and local settings:
                </span>
                <button
                  disabled={isDeletingAccountData}
                  onClick={async () => {
                    if (isDeletingAccountData) return;
                    setIsDeletingAccountData(true);
                    setDeletionFeedback(null);
                    try {
                      const result = await onDeleteAllUserData();
                      if (result && typeof result === 'object' && 'status' in result) {
                        setDeletionFeedback({
                          status: result.status,
                          message: formatAccountDeletionSummary(result, isLoggedIn),
                          retryable: result.retryable,
                        });
                        if (result.status === 'completed') {
                          setConfirmDeleteAccount(false);
                        }
                      } else {
                        setConfirmDeleteAccount(false);
                      }
                    } catch {
                      const fallbackMessage =
                        'Account data deletion failed due to an unexpected error. Please retry.';
                      setDeletionFeedback({
                        status: 'failed',
                        message: fallbackMessage,
                        retryable: true,
                      });
                      if (showToast) showToast(fallbackMessage);
                    } finally {
                      setIsDeletingAccountData(false);
                    }
                  }}
                  className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold"
                >
                  {isDeletingAccountData
                    ? 'Deleting...'
                    : deletionFeedback?.retryable
                    ? 'Retry Delete All My Data'
                    : 'Confirm Delete All My Data'}
                </button>
                <button
                  disabled={isDeletingAccountData}
                  onClick={() => setConfirmDeleteAccount(false)}
                  className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 disabled:opacity-60 text-slate-700 dark:text-slate-300 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => {
                  setDeletionFeedback(null);
                  setConfirmDeleteAccount(true);
                }}
                className="px-4 py-2 rounded-xl bg-rose-100 dark:bg-rose-600/20 hover:bg-rose-200 dark:hover:bg-rose-600/30 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-bold"
              >
                Delete My Data (Purge All Workspaces &amp; Bills)
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

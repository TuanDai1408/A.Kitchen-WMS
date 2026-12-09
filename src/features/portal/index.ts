import {
  uploadedFiles,
  onChonFile,
  onSelectFiles,
  renderUploadedFiles,
  removeFile,
  resetChungTuForm,
  resetVoucherForm,
  luuChungTuForm,
  saveVoucher,
  taiTemplateChungTu,
  importExcelChungTu,
  switchVoucherSubView,
} from './vouchers';

import {
  bcAnhFiles,
  bcNguoiBaoCaoChange,
  tinhTongSuat,
  bcChonAnh,
  bcRenderAnh,
  bcXoaAnh,
  resetBaoCao,
  guiBaoCao,
  submitCateringReport,
  loadBcStaffList,
  bcFilterStaffList,
  bcSetAllWorkDays,
  bcUpdateStaffField,
  bcToggleStaffMeal,
  bcSetAllStaffMeal,
  loadBcSiteDefaults,
  bcScheduleSaveSiteDefaults,
  bcSaveSiteDefaultsNow,
  loadBcHistory,
  filterBcHistory,
  viewBcHistoryDetail,
  exportBcHistoryExcel,
  sendBcHistoryTeams,
  editBcHistoryRecord,
  deleteBcHistoryRecord,
  confirmDeleteBcHistoryRecord,
  cancelBcEdit
} from './catering-report';

import {
  buildCateringSummaryExcel,
  exportCateringTemplateExcel,
  sendCateringExcelToTeams,
  autoSyncMonthlyCateringExcel
} from './catering-excel';

import {
  auditRawItems,
  auditItems,
  switchKkSubView,
  loadAudit,
  onAuditSapDateChange,
  loadPortalAuditHistory,
  filterPortalAuditHistory,
  populateAuditFilters,
  onAuditNganhChange,
  filterAuditItems,
  onKkDiscrepancyFilterChange,
  resetAuditFilters,
  updateAuditCounts,
  toggleAuditItemSelection,
  removeAuditSelectedItem,
  clearAuditSelection,
  onAuditNoteChange,
  renderAuditSelectedSlip,
  renderAuditList,
  onAuditChange,
  onAuditActualChange,
  downloadAuditImportTemplate,
  importAuditExcel,
  saveAudit,
  exportAuditExcel
} from './audit';

import {
  switchBcSubView,
  initMealAcceptanceDefaults,
  recalcMealAcceptanceTotals,
  resetMealAcceptanceForm,
  downloadOriginalAcceptancePdf,
  printMealAcceptanceForm,
  downloadMealAcceptanceDoc,
  saveMealAcceptanceRecord,
  loadMealAcceptanceList,
  filterMealAcceptanceList,
  triggerQuickUploadSignedAcceptance,
  onMaQuickUploadFileSelected,
  sendMealAcceptanceToTeams,
  viewMealAcceptanceDetail,
  closeMealAcceptanceDetailModal,
  deleteSignedFileFromAcceptance,
  editMealAcceptanceRecord,
  deleteMealAcceptanceRecord
} from './meal-acceptance';

import {
  loadSiteTeamsChannels,
  renderSiteTeamsChannelsPanel,
  syncVoucherTeamsSelector,
  syncMealAcceptanceTeamsSelector,
  onVoucherTeamsTargetChange,
  onMealAcceptanceTeamsTargetChange,
  onVoucherForwardToggleChange,
  onMaTeamsForwardToggleChange,
  applyTeamsDefaultToggle,
  applyMaTeamsDefaultToggle,
  copyLastVoucherTeamsMessage,
  openTeamsWebhookConfigModal,
  closeTeamsWebhookConfigModal,
  saveTeamsWebhookConfig
} from './teams-channels';

import {
  loadSiteDocuments,
  onSiteDocsSearchInput,
  setSiteDocsTypeFilter,
  navigateSiteDocsPath,
  openSiteDocPreview,
  deleteSiteDocItem,
  openSiteDocsConfigModal,
  switchSdConfigTab,
  saveSiteDocFolderLink,
  saveManualSiteDoc,
  openCreateSiteDocFolderModal,
  submitCreateSiteDocFolder,
  openUploadSiteDocModal,
  submitUploadSiteDoc
} from './site-docs';

import {
  fmtDate,
  cellCode,
  cellDate,
  cellBadge,
  cellFiles,
  cellPerson,
  cellSite
} from './helpers';

import { escapeHtml } from '@/ts/utils/formatters';

export * from './types';
export * from './helpers';
export * from './vouchers';
export * from './catering-report';
export * from './audit';
export * from './meal-acceptance';
export * from './teams-channels';
export * from './site-docs';

// Bind to window for HTML inline event handlers & backwards compatibility
if (typeof window !== 'undefined') {
  const w = window as any;

  // Vouchers
  w.uploadedFiles = uploadedFiles;
  w.onChonFile = onChonFile;
  w.onSelectFiles = onSelectFiles;
  w.renderUploadedFiles = renderUploadedFiles;
  w.removeFile = removeFile;
  w.resetChungTuForm = resetChungTuForm;
  w.resetVoucherForm = resetVoucherForm;
  w.luuChungTuForm = luuChungTuForm;
  w.saveVoucher = saveVoucher;
  w.taiTemplateChungTu = taiTemplateChungTu;
  w.importExcelChungTu = importExcelChungTu;
  w.switchVoucherSubView = switchVoucherSubView;

  // Catering Report
  w.bcAnhFiles = bcAnhFiles;
  w.bcNguoiBaoCaoChange = bcNguoiBaoCaoChange;
  w.tinhTongSuat = tinhTongSuat;
  w.bcChonAnh = bcChonAnh;
  w.bcRenderAnh = bcRenderAnh;
  w.bcXoaAnh = bcXoaAnh;
  w.resetBaoCao = resetBaoCao;
  w.guiBaoCao = guiBaoCao;
  w.submitCateringReport = submitCateringReport;
  w.loadBcStaffList = loadBcStaffList;
  w.bcFilterStaffList = bcFilterStaffList;
  w.bcSetAllWorkDays = bcSetAllWorkDays;
  w.bcUpdateStaffField = bcUpdateStaffField;
  w.bcToggleStaffMeal = bcToggleStaffMeal;
  w.bcSetAllStaffMeal = bcSetAllStaffMeal;
  w.loadBcSiteDefaults = loadBcSiteDefaults;
  w.bcScheduleSaveSiteDefaults = bcScheduleSaveSiteDefaults;
  w.bcSaveSiteDefaultsNow = bcSaveSiteDefaultsNow;
  w.loadBcHistory = loadBcHistory;
  w.filterBcHistory = filterBcHistory;
  w.viewBcHistoryDetail = viewBcHistoryDetail;
  w.exportBcHistoryExcel = exportBcHistoryExcel;
  w.sendBcHistoryTeams = sendBcHistoryTeams;
  w.editBcHistoryRecord = editBcHistoryRecord;
  w.deleteBcHistoryRecord = deleteBcHistoryRecord;
  w.confirmDeleteBcHistoryRecord = confirmDeleteBcHistoryRecord;
  w.cancelBcEdit = cancelBcEdit;

  // Meal Acceptance (Biên bản nghiệm thu suất ăn)
  w.switchBcSubView = switchBcSubView;
  w.initMealAcceptanceDefaults = initMealAcceptanceDefaults;
  w.recalcMealAcceptanceTotals = recalcMealAcceptanceTotals;
  w.resetMealAcceptanceForm = resetMealAcceptanceForm;
  w.downloadOriginalAcceptancePdf = downloadOriginalAcceptancePdf;
  w.printMealAcceptanceForm = printMealAcceptanceForm;
  w.downloadMealAcceptanceDoc = downloadMealAcceptanceDoc;
  w.saveMealAcceptanceRecord = saveMealAcceptanceRecord;
  w.loadMealAcceptanceList = loadMealAcceptanceList;
  w.filterMealAcceptanceList = filterMealAcceptanceList;
  w.triggerQuickUploadSignedAcceptance = triggerQuickUploadSignedAcceptance;
  w.onMaQuickUploadFileSelected = onMaQuickUploadFileSelected;
  w.sendMealAcceptanceToTeams = sendMealAcceptanceToTeams;
  w.buildCateringSummaryExcel = buildCateringSummaryExcel;
  w.exportCateringTemplateExcel = exportCateringTemplateExcel;
  w.sendCateringExcelToTeams = sendCateringExcelToTeams;
  w.autoSyncMonthlyCateringExcel = autoSyncMonthlyCateringExcel;
  w.viewMealAcceptanceDetail = viewMealAcceptanceDetail;
  w.closeMealAcceptanceDetailModal = closeMealAcceptanceDetailModal;
  w.deleteSignedFileFromAcceptance = deleteSignedFileFromAcceptance;
  w.editMealAcceptanceRecord = editMealAcceptanceRecord;
  w.deleteMealAcceptanceRecord = deleteMealAcceptanceRecord;

  // Microsoft Teams Channels & Voucher Forwarding
  w.loadSiteTeamsChannels = loadSiteTeamsChannels;
  w.renderSiteTeamsChannelsPanel = renderSiteTeamsChannelsPanel;
  w.syncVoucherTeamsSelector = syncVoucherTeamsSelector;
  w.syncMealAcceptanceTeamsSelector = syncMealAcceptanceTeamsSelector;
  w.onVoucherTeamsTargetChange = onVoucherTeamsTargetChange;
  w.onMealAcceptanceTeamsTargetChange = onMealAcceptanceTeamsTargetChange;
  w.onVoucherForwardToggleChange = onVoucherForwardToggleChange;
  w.onMaTeamsForwardToggleChange = onMaTeamsForwardToggleChange;
  w.applyTeamsDefaultToggle = applyTeamsDefaultToggle;
  w.applyMaTeamsDefaultToggle = applyMaTeamsDefaultToggle;
  w.copyLastVoucherTeamsMessage = copyLastVoucherTeamsMessage;
  w.openTeamsWebhookConfigModal = openTeamsWebhookConfigModal;
  w.closeTeamsWebhookConfigModal = closeTeamsWebhookConfigModal;
  w.saveTeamsWebhookConfig = saveTeamsWebhookConfig;

  // Audit
  w.auditRawItems = auditRawItems;
  w.auditItems = auditItems;
  w.switchKkSubView = switchKkSubView;
  w.loadAudit = loadAudit;
  w.onAuditSapDateChange = onAuditSapDateChange;
  w.loadPortalAuditHistory = loadPortalAuditHistory;
  w.filterPortalAuditHistory = filterPortalAuditHistory;
  w.populateAuditFilters = populateAuditFilters;
  w.onAuditNganhChange = onAuditNganhChange;
  w.filterAuditItems = filterAuditItems;
  w.onKkDiscrepancyFilterChange = onKkDiscrepancyFilterChange;
  w.resetAuditFilters = resetAuditFilters;
  w.updateAuditCounts = updateAuditCounts;
  w.toggleAuditItemSelection = toggleAuditItemSelection;
  w.removeAuditSelectedItem = removeAuditSelectedItem;
  w.clearAuditSelection = clearAuditSelection;
  w.onAuditNoteChange = onAuditNoteChange;
  w.renderAuditSelectedSlip = renderAuditSelectedSlip;
  w.renderAuditList = renderAuditList;
  w.onAuditChange = onAuditChange;
  w.onAuditActualChange = onAuditActualChange;
  w.downloadAuditImportTemplate = downloadAuditImportTemplate;
  w.importAuditExcel = importAuditExcel;
  w.saveAudit = saveAudit;
  w.exportAuditExcel = exportAuditExcel;

  // Site Documents (OneDrive + Power Automate)
  w.loadSiteDocuments = loadSiteDocuments;
  w.onSiteDocsSearchInput = onSiteDocsSearchInput;
  w.setSiteDocsTypeFilter = setSiteDocsTypeFilter;
  w.navigateSiteDocsPath = navigateSiteDocsPath;
  w.openSiteDocPreview = openSiteDocPreview;
  w.deleteSiteDocItem = deleteSiteDocItem;
  w.openSiteDocsConfigModal = openSiteDocsConfigModal;
  w.switchSdConfigTab = switchSdConfigTab;
  w.saveSiteDocFolderLink = saveSiteDocFolderLink;
  w.saveManualSiteDoc = saveManualSiteDoc;
  w.openCreateSiteDocFolderModal = openCreateSiteDocFolderModal;
  w.submitCreateSiteDocFolder = submitCreateSiteDocFolder;
  w.openUploadSiteDocModal = openUploadSiteDocModal;
  w.submitUploadSiteDoc = submitUploadSiteDoc;

  // Formatters & Cells
  w.fmtDate = fmtDate;
  w.cellCode = cellCode;
  w.cellDate = cellDate;
  w.cellBadge = cellBadge;
  w.cellFiles = cellFiles;
  w.cellPerson = cellPerson;
  w.cellSite = cellSite;
  w.escapeHtml = escapeHtml;
}

import {
  getAppItems,
  setAppItems,
  renderOrderTable,
  filterItems,
  onQtyChange,
  calcBudget,
  renderOrderCartSummary,
  removeOrderCartItem,
  clearOrderCart
} from './order-table';
import {
  loadQuota,
  reviewOrder,
  submitOrder,
  switchOrderSubView,
  syncOrderMonthPickerUI,
  onOrderMonthSelectChange,
  stepOrderMonth,
  setOrderMonthPreset
} from './order-actions';
import {
  downloadOrderImportTemplate,
  triggerOrderFileImport,
  handleOrderFileImport,
  applyOrderImportPreview,
  applyAndSubmitOrderImport
} from './order-import';
import {
  toggleMonthPickerPopover,
  changeMonthPickerYear,
  pickMonthFromPopover,
  stepVisualMonthPicker
} from './month-picker';
import {
  checkVtthOrderReminder,
  openVtthReminderPopup,
  closeVtthReminderPopup,
  openVtthOrderFromReminder,
  getVtthReminderState,
  getVtthReminderUnreadCount,
  markVtthReminderRead,
  tryFlushQueuedVtthPopup
} from './vtth-reminder';

export * from './types';
export * from './order-table';
export * from './order-actions';
export * from './order-import';
export * from './month-picker';
export * from './vtth-reminder';

// Attach all functions to window for 100% backward compatibility
const win = window as any;

win.loadQuota = loadQuota;
win.renderOrderTable = renderOrderTable;
win.filterItems = filterItems;
win.onQtyChange = onQtyChange;
win.calcBudget = calcBudget;
win.renderOrderCartSummary = renderOrderCartSummary;
win.removeOrderCartItem = removeOrderCartItem;
win.clearOrderCart = clearOrderCart;
win.reviewOrder = reviewOrder;
win.submitOrder = submitOrder;
win.switchOrderSubView = switchOrderSubView;
win.syncOrderMonthPickerUI = syncOrderMonthPickerUI;
win.onOrderMonthSelectChange = onOrderMonthSelectChange;
win.stepOrderMonth = stepOrderMonth;
win.setOrderMonthPreset = setOrderMonthPreset;
win.toggleMonthPickerPopover = toggleMonthPickerPopover;
win.changeMonthPickerYear = changeMonthPickerYear;
win.pickMonthFromPopover = pickMonthFromPopover;
win.stepVisualMonthPicker = stepVisualMonthPicker;
win.downloadOrderImportTemplate = downloadOrderImportTemplate;
win.triggerOrderFileImport = triggerOrderFileImport;
win.handleOrderFileImport = handleOrderFileImport;
win.applyOrderImportPreview = applyOrderImportPreview;
win.applyAndSubmitOrderImport = applyAndSubmitOrderImport;
win.getAppOrderItems = getAppItems;
win.setAppOrderItems = setAppItems;
win.checkVtthOrderReminder = checkVtthOrderReminder;
win.openVtthReminderPopup = openVtthReminderPopup;
win.closeVtthReminderPopup = closeVtthReminderPopup;
win.openVtthOrderFromReminder = openVtthOrderFromReminder;
win.getVtthReminderState = getVtthReminderState;
win.getVtthReminderUnreadCount = getVtthReminderUnreadCount;
win.markVtthReminderRead = markVtthReminderRead;
win.tryFlushQueuedVtthPopup = tryFlushQueuedVtthPopup;


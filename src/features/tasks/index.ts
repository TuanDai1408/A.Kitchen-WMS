import {
  loadOpsTasks,
  switchOpsTaskSubTab,
  setOpsTaskScope,
  setOpsTaskStatusFilter,
  onOpsTaskSearchInput,
  quickAcknowledgeTask,
  quickApproveTask,
  exportOpsTasksReport,
  onOpsTaskCategoryFilterChange,
  onTaskCardDragStart,
  onTaskCardDragEnd,
  onTaskColDragOver,
  onTaskColDragLeave,
  onTaskColDrop,
  moveTaskToStage
} from './task-board';

import {
  openCreateTaskModal,
  closeCreateTaskModal,
  renderCreateModalAssigneeOptions,
  onTaskTemplateSelect,
  addCreateChecklistItem,
  updateCreateChecklistItem,
  removeCreateChecklistItem,
  onTaskTargetModeChange,
  submitCreateTask,
  openTaskDetailModal,
  closeTaskDetailModal,
  toggleTaskDetailChecklist,
  handleTaskFileUpload,
  removeTaskEvidenceFile,
  submitTaskStatusAction,
  submitTaskComment,
  triggerTaskRemind,
  deleteTaskAction,
  openTaskTargetTab,
  checkTaskNotificationsAndPopup,
  toggleHeaderTaskNotifDropdown,
  openTaskFromNotification,
  markAllTaskNotifsRead,
  openTaskArrivalPopup,
  closeTaskArrivalPopup,
  acknowledgeAllPopupTasks,
  openEmailConfigModal,
  closeEmailConfigModal,
  submitEmailConfig,
  sendTestEmailAction
} from './task-modals';

export * from './types';
export * from './api';
export * from './export';
export * from './task-board';
export * from './task-modals';

if (typeof window !== 'undefined') {
  const w = window as any;
  w.loadOpsTasks = loadOpsTasks;
  w.switchOpsTaskSubTab = switchOpsTaskSubTab;
  w.setOpsTaskScope = setOpsTaskScope;
  w.setOpsTaskStatusFilter = setOpsTaskStatusFilter;
  w.onOpsTaskSearchInput = onOpsTaskSearchInput;
  w.quickAcknowledgeTask = quickAcknowledgeTask;
  w.quickApproveTask = quickApproveTask;
  w.exportOpsTasksReport = exportOpsTasksReport;
  w.onOpsTaskCategoryFilterChange = onOpsTaskCategoryFilterChange;
  w.onTaskCardDragStart = onTaskCardDragStart;
  w.onTaskCardDragEnd = onTaskCardDragEnd;
  w.onTaskColDragOver = onTaskColDragOver;
  w.onTaskColDragLeave = onTaskColDragLeave;
  w.onTaskColDrop = onTaskColDrop;
  w.moveTaskToStage = moveTaskToStage;

  w.openCreateTaskModal = openCreateTaskModal;
  w.closeCreateTaskModal = closeCreateTaskModal;
  w.renderCreateModalAssigneeOptions = renderCreateModalAssigneeOptions;
  w.onTaskTemplateSelect = onTaskTemplateSelect;
  w.addCreateChecklistItem = addCreateChecklistItem;
  w.updateCreateChecklistItem = updateCreateChecklistItem;
  w.removeCreateChecklistItem = removeCreateChecklistItem;
  w.onTaskTargetModeChange = onTaskTargetModeChange;
  w.submitCreateTask = submitCreateTask;
  w.openTaskDetailModal = openTaskDetailModal;
  w.closeTaskDetailModal = closeTaskDetailModal;
  w.toggleTaskDetailChecklist = toggleTaskDetailChecklist;
  w.handleTaskFileUpload = handleTaskFileUpload;
  w.removeTaskEvidenceFile = removeTaskEvidenceFile;
  w.submitTaskStatusAction = submitTaskStatusAction;
  w.submitTaskComment = submitTaskComment;
  w.triggerTaskRemind = triggerTaskRemind;
  w.deleteTaskAction = deleteTaskAction;
  w.openTaskTargetTab = openTaskTargetTab;
  w.checkTaskNotificationsAndPopup = checkTaskNotificationsAndPopup;
  w.toggleHeaderTaskNotifDropdown = toggleHeaderTaskNotifDropdown;
  w.openTaskFromNotification = openTaskFromNotification;
  w.markAllTaskNotifsRead = markAllTaskNotifsRead;
  w.openTaskArrivalPopup = openTaskArrivalPopup;
  w.closeTaskArrivalPopup = closeTaskArrivalPopup;
  w.acknowledgeAllPopupTasks = acknowledgeAllPopupTasks;
  w.openEmailConfigModal = openEmailConfigModal;
  w.closeEmailConfigModal = closeEmailConfigModal;
  w.submitEmailConfig = submitEmailConfig;
  w.sendTestEmailAction = sendTestEmailAction;

  // Close notification dropdown on outside click
  document.addEventListener('click', (e: MouseEvent) => {
    const wrap = document.getElementById('headerTaskBellWrap');
    const dd = document.getElementById('headerTaskNotifDropdown');
    if (wrap && dd && !dd.classList.contains('hidden') && !wrap.contains(e.target as Node)) {
      dd.classList.add('hidden');
    }
  });
}

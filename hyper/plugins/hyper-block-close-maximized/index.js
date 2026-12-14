// hyper-pane으로 최대화(cmd+enter)한 상태에서는 cmd+w(pane:close)를 무시한다.
// 최대화한 창을 닫으면 원래 분할 창 묶음이 숨김 상태로 남아 빈 창만 보이기 때문이다.
exports.middleware = store => next => action => {
  if (action.type === 'TERM_GROUP_EXIT_ACTIVE') {
    const {termGroups} = store.getState();
    const saved = termGroups.maximizeSave;
    if (saved && saved[termGroups.activeRootGroup]) return;
  }
  return next(action);
};

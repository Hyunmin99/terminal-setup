// 터미널 출력에 MARK 시퀀스가 섞여 오면 해당 pane 가운데에 체크 표시를 띄운다.
// 시간이 지나도 사라지지 않고, 그 pane에 포커스가 들어오거나 그 pane에 입력하면 서서히 지운다.
// Claude Code의 Stop/Notification 훅이 자기 tty로 이 시퀀스를 쓴다 (~/.claude/hooks/hyper-done-check/notify.sh).
const MARK = '\x1b]7777;done\x07';
const EVENT = 'hyper-done-check';
const DISMISS_EVENT = 'hyper-done-check-dismiss';
const FADE_MS = 600;

exports.middleware = store => next => action => {
  // 포커스 보고 시퀀스(ESC[I, ESC[O)는 pane을 옮길 때 이전 pane에서도 나가므로 입력으로 치지 않는다.
  if (action.type === 'SESSION_USER_DATA' && String(action.data).replace(/\x1b\[[IO]/g, '') !== '') {
    window.dispatchEvent(new CustomEvent(DISMISS_EVENT, {detail: store.getState().sessions.activeUid}));
  }
  if (action.type === 'SESSION_PTY_DATA' && typeof action.data === 'string' && action.data.includes(MARK)) {
    window.dispatchEvent(new CustomEvent(EVENT, {detail: action.uid}));
    action = Object.assign({}, action, {data: action.data.split(MARK).join('')});
  }
  return next(action);
};

exports.decorateTerm = (Term, {React}) => {
  return class extends React.Component {
    constructor(props) {
      super(props);
      this.state = {phase: 'hidden', key: 0};
      this.onMark = this.onMark.bind(this);
      this.onDismiss = this.onDismiss.bind(this);
      this.onWindowFocus = this.onWindowFocus.bind(this);
    }
    componentDidMount() {
      window.addEventListener(EVENT, this.onMark);
      window.addEventListener(DISMISS_EVENT, this.onDismiss);
      window.addEventListener('focus', this.onWindowFocus);
    }
    componentDidUpdate(prev) {
      if (this.props.isTermActive && !prev.isTermActive) this.dismiss();
    }
    componentWillUnmount() {
      window.removeEventListener(EVENT, this.onMark);
      window.removeEventListener(DISMISS_EVENT, this.onDismiss);
      window.removeEventListener('focus', this.onWindowFocus);
      clearTimeout(this.hideTimer);
    }
    onMark(e) {
      if (e.detail !== this.props.uid) return;
      clearTimeout(this.hideTimer);
      this.setState(s => ({phase: 'shown', key: s.key + 1}));
    }
    onDismiss(e) {
      if (e.detail === this.props.uid) this.dismiss();
    }
    onWindowFocus() {
      if (this.props.isTermActive) this.dismiss();
    }
    dismiss() {
      if (this.state.phase !== 'shown') return;
      this.setState({phase: 'fading'});
      this.hideTimer = setTimeout(() => this.setState({phase: 'hidden'}), FADE_MS);
    }
    render() {
      const {phase, key} = this.state;
      const overlay = phase === 'hidden' ? null : React.createElement(
        'div',
        {
          key,
          style: {
            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            pointerEvents: 'none', zIndex: 100,
            opacity: phase === 'fading' ? 0 : 1,
            transition: `opacity ${FADE_MS}ms ease-out`
          }
        },
        React.createElement('div', {
          style: {
            width: 96, height: 96, borderRadius: '50%',
            background: 'rgba(248,28,229,0.85)',
            boxShadow: '0 0 0 6px rgba(248,28,229,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            animation: 'hyperDoneCheckPop 220ms cubic-bezier(0.2, 0.9, 0.3, 1.3)'
          },
          dangerouslySetInnerHTML: {
            __html: '<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
          }
        }),
        React.createElement('style', null,
          '@keyframes hyperDoneCheckPop{from{transform:scale(.6);opacity:0}to{transform:scale(1);opacity:1}}')
      );
      return React.createElement(
        'div',
        {style: {position: 'relative', width: '100%', height: '100%'}},
        React.createElement(Term, this.props),
        overlay
      );
    }
  };
};

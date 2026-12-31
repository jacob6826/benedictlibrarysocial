import React from 'react'

/* ---------- Small text helpers ---------- */

/** plural(1, 'volume') -> "1 volume"; plural(3, 'volume') -> "3 volumes" */
export function plural(count, singular, pluralForm) {
  const n = Number(count) || 0;
  return `${n.toLocaleString()} ${n === 1 ? singular : (pluralForm || singular + 's')}`;
}

/* ---------- Icons (drawn, so they inherit colour and scale cleanly) ---------- */

const iconProps = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };
export const MenuIcon = () => <svg {...iconProps}><path d="M4 7h16M4 12h16M4 17h16" /></svg>;
export const CloseIcon = () => <svg {...iconProps}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const BackIcon = () => <svg {...iconProps} width="18" height="18"><path d="M15 5l-7 7 7 7" /></svg>;
export const ChevronUpIcon = () => <svg {...iconProps} width="18" height="18"><path d="M6 15l6-6 6 6" /></svg>;
export const ChevronDownIcon = () => <svg {...iconProps} width="18" height="18"><path d="M6 9l6 6 6-6" /></svg>;
export const PlusIcon = () => <svg {...iconProps}><path d="M12 5v14M5 12h14" /></svg>;
export const SettingsIcon = () => <svg {...iconProps}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg>;
/* Room icons: an open book, book spines, a bookmark, two readers */
export const DeskIcon = () => <svg {...iconProps} width="22" height="22"><path d="M12 7c-2-1.4-4.7-2-8-2v13c3.3 0 6 .6 8 2 2-1.4 4.7-2 8-2V5c-3.3 0-6 .6-8 2zM12 7v13" /></svg>;
export const LibraryIcon = () => <svg {...iconProps} width="22" height="22"><path d="M5 4v16M9.5 4v16M14 7l4.5 13M3 20h18" /></svg>;
export const ReadingIcon = () => <svg {...iconProps} width="22" height="22"><path d="M7 4h10v16l-5-4-5 4z" /></svg>;
export const PeopleIcon = () => <svg {...iconProps} width="22" height="22"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1.5a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4V20M16 4.7a3.5 3.5 0 0 1 0 6.6M21.5 20v-1.5a4 4 0 0 0-3-3.85" /></svg>;

/* ---------- Book cover with a real fallback ---------- */

export function BookCover({ label, small, muted, coverUrl }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { setFailed(false); }, [coverUrl]);
  // Long single words (e.g. "Middlemarch") get a tighter label so they are not split mid-word.
  const longestWord = String(label || '').split(/\s+/).reduce((n, w) => Math.max(n, w.length), 0);
  const classes = `bookCover ${small ? 'small' : ''} ${muted ? 'mutedCover' : ''} ${longestWord >= 10 ? 'tightLabel' : ''}`;
  if (coverUrl && !failed) {
    return (
      <div className={`${classes} hasImage`}>
        <span className="bookCoverLabel" aria-hidden="true">{label}</span>
        <img src={coverUrl} alt={label ? `Cover of ${label}` : 'Book cover'} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      </div>
    );
  }
  return <div className={classes}><span className="bookCoverLabel">{label}</span></div>;
}

/* ---------- Rating: always shows the full 7-point scale ---------- */

const STAR_PATH = 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9L12 2.6z';
export function Stars({ rating, max = 7, size = 14, showValue = false }) {
  const value = Math.max(0, Math.min(max, Math.round(Number(rating) || 0)));
  if (!value) return null;
  return (
    <span className="stars" role="img" aria-label={`Rated ${value} out of ${max}`} title={`${value} out of ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={i < value ? 'star on' : 'star'}>
          <path d={STAR_PATH} />
        </svg>
      ))}
      {showValue && <span className="starsValue">{value}/{max}</span>}
    </span>
  );
}

/* ---------- In-app messages and confirmations (replace browser alert/confirm) ---------- */

let listeners = [];
let state = { toasts: [], dialog: null };
let nextId = 1;
const emit = () => listeners.forEach((l) => l(state));
const setState = (patch) => { state = { ...state, ...patch }; emit(); };

/** Shows a short message at the bottom of the screen. tone: 'info' | 'success' | 'error' */
export function notify(message, tone = 'info') {
  const id = nextId++;
  setState({ toasts: [...state.toasts, { id, message: String(message), tone }] });
  const lifetime = tone === 'error' ? 8000 : 5000;
  setTimeout(() => dismissToast(id), lifetime);
  return id;
}
function dismissToast(id) {
  setState({ toasts: state.toasts.filter((t) => t.id !== id) });
}

/** Asks the reader to confirm. Resolves to true or false. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    if (state.dialog) state.dialog.resolve(false);
    setState({ dialog: { title, message, confirmLabel, cancelLabel, danger, resolve } });
  });
}

function ConfirmDialog({ dialog }) {
  const cancelRef = React.useRef(null);
  const confirmRef = React.useRef(null);
  const previousFocus = React.useRef(null);

  const close = React.useCallback((result) => {
    dialog.resolve(result);
    setState({ dialog: null });
  }, [dialog]);

  React.useEffect(() => {
    previousFocus.current = document.activeElement;
    // Destructive questions start on Cancel so Enter cannot delete by accident.
    (dialog.danger ? cancelRef.current : confirmRef.current)?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Tab') {
        const first = cancelRef.current, last = confirmRef.current;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previousFocus.current && previousFocus.current.focus) previousFocus.current.focus();
    };
  }, [dialog, close]);

  return (
    <div className="dialogScrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(false); }}>
      <div className="dialogCard" role="alertdialog" aria-modal="true" aria-labelledby="dialogTitle" aria-describedby={dialog.message ? 'dialogMessage' : undefined}>
        <h2 id="dialogTitle" className="dialogTitle">{dialog.title}</h2>
        {dialog.message && <p id="dialogMessage" className="dialogMessage">{dialog.message}</p>}
        <div className="dialogActions">
          <button type="button" ref={cancelRef} className="btn btnQuiet" onClick={() => close(false)}>{dialog.cancelLabel}</button>
          <button type="button" ref={confirmRef} className={`btn ${dialog.danger ? 'btnDanger' : 'btnPrimary'}`} onClick={() => close(true)}>{dialog.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Mount once near the root. Renders messages and the confirmation dialog. */
export function UIHost() {
  const [snapshot, setSnapshot] = React.useState(state);
  React.useEffect(() => {
    listeners.push(setSnapshot);
    return () => { listeners = listeners.filter((l) => l !== setSnapshot); };
  }, []);
  return (
    <>
      <div className="toastStack" role="status" aria-live="polite">
        {snapshot.toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span>{t.message}</span>
            <button type="button" className="toastClose" aria-label="Dismiss message" onClick={() => dismissToast(t.id)}><CloseIcon /></button>
          </div>
        ))}
      </div>
      {snapshot.dialog && <ConfirmDialog dialog={snapshot.dialog} />}
    </>
  );
}

/* ---------- Keyboard support for elements that act as buttons ---------- */

/** Spread onto a non-button element so it is focusable and responds to Enter/Space. */
export function pressable(onPress) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: onPress,
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(e); }
    },
  };
}

/* ---------- A small framed dialog (used by the importers) ---------- */

export function Modal({ title, onClose, children }) {
  const cardRef = React.useRef(null);
  React.useEffect(() => {
    const previous = document.activeElement;
    cardRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !cardRef.current) return;
      const focusable = cardRef.current.querySelectorAll('button, input, a[href], select, textarea');
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous && previous.focus) previous.focus();
    };
  }, [onClose]);

  return (
    <div className="dialogScrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialogCard modalCard" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={cardRef}>
        <div className="modalHead">
          <h2 className="dialogTitle">{title}</h2>
          <button type="button" className="iconButton" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- Rating picker for forms ---------- */

export function RatingInput({ value, onChange, max = 7, labelledBy }) {
  const current = Number(value) || 0;
  return (
    <div className="ratingInput" role="radiogroup" aria-labelledby={labelledBy}>
      {Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        return (
          <button key={n} type="button" role="radio" aria-checked={current === n} aria-label={`${n} out of ${max}`} className={`ratingStar${n <= current ? ' on' : ''}`} onClick={() => onChange(n)}>
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d={STAR_PATH} /></svg>
          </button>
        );
      })}
      <span className="ratingValue">{current ? `${current} of ${max}` : 'Not rated'}</span>
      {current > 0 && <button type="button" className="linkButton" onClick={() => onChange(0)}>Clear</button>}
    </div>
  );
}

import React from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { signOut } from 'firebase/auth'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { auth, db } from './firebase'
import { BackIcon, CloseIcon, MenuIcon } from './ui'

/* One list drives the menu, so a section has the same name everywhere it appears. */
export const NAV_GROUPS = [
  {
    label: 'Collection',
    items: [
      { to: '/stacks', label: 'The Stacks' },
      { to: '/archives', label: 'The Archives' },
      { to: '/catalog', label: 'The Catalog' },
      { to: '/series', label: 'The Series' },
      { to: '/wishlist', label: 'The Wishlist' },
      { to: '/departures', label: 'The Ledger of Departures' },
    ],
  },
  {
    label: 'Reading',
    items: [
      { to: '/queue', label: 'The Reading Queue' },
      { to: '/annals', label: 'The Reading Annals' },
      { to: '/challenge', label: 'The Reading Challenge' },
      { to: '/commonplace', label: 'The Commonplace Book' },
      { to: '/insights', label: 'Library Insights' },
    ],
  },
  {
    label: 'Lending and friends',
    items: [
      { to: '/circulation', label: 'The Circulation Desk' },
      { to: '/friends', label: 'Friends', badge: 'pending' },
    ],
  },
];

const BACK_TARGETS = [
  ['/stacks', 'The Stacks'],
  ['/archives', 'The Archives'],
  ['/circulation', 'Circulation'],
  ['/queue', 'Queue'],
  ['/annals', 'Annals'],
  ['/catalog', 'Catalog'],
];

function Crest() {
  return (
    <svg viewBox="0 15 100 43" fill="none" className="headerCrest" aria-hidden="true" focusable="false">
      <path d="M35 15H65V35C65 48 50 58 50 58C50 58 35 48 35 35V15Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M26 20C22 26 22 36 30 43" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 3" />
      <path d="M74 20C78 26 78 36 70 43" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 3" />
      <path d="M 50,21 C 46,19 41,19 37,21 V 34 C 41,32 46,32 50,34 C 54,32 59,32 63,34 V 21 C 59,19 54,19 50,21 Z" fill="var(--bg)" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M 50,21 V 34" stroke="currentColor" strokeWidth="2" />
      <path d="M50 8L52 12L56 12L53 14L54 18L50 16L46 18L47 14L44 12L48 12L50 8Z" fill="currentColor" />
    </svg>
  );
}

function usePendingRequests() {
  const [count, setCount] = React.useState(0);
  const uid = auth.currentUser ? auth.currentUser.uid : null;
  React.useEffect(() => {
    if (!uid) { setCount(0); return undefined; }
    const q = query(collection(db, 'friendships'), where('users', 'array-contains', uid));
    return onSnapshot(q, (snapshot) => {
      let pending = 0;
      snapshot.docs.forEach((docSnap) => {
        const f = docSnap.data();
        if (f.status === 'pending_uid1_sent' && f.uid2 === uid) pending++;
        else if (f.status === 'pending_uid2_sent' && f.uid1 === uid) pending++;
      });
      setCount(pending);
    }, (err) => console.error('Error loading friend requests:', err));
  }, [uid]);
  return count;
}

function NavDrawer({ onClose, pendingCount, isDark, onToggleTheme }) {
  const closeRef = React.useRef(null);
  const drawerRef = React.useRef(null);

  React.useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll('a[href], button');
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous && previous.focus) previous.focus();
    };
  }, [onClose]);

  const linkClass = ({ isActive }) => `navLink${isActive ? ' active' : ''}`;

  return (
    <div className="navScrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <nav id="site-menu" ref={drawerRef} className="navDrawer" role="dialog" aria-modal="true" aria-label="Library menu">
        <div className="navDrawerTop">
          <span className="navDrawerTitle">Benedict Library</span>
          <button type="button" ref={closeRef} className="iconButton" onClick={onClose} aria-label="Close menu"><CloseIcon /></button>
        </div>

        <NavLink to="/" end className={linkClass} onClick={onClose}>Home</NavLink>
        <Link to="/add-book" className="btn btnPrimary navAdd" onClick={onClose}>Add a Book</Link>

        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="navGroup">
            <div className="navGroupLabel" id={`nav-${group.label}`}>{group.label}</div>
            <ul aria-labelledby={`nav-${group.label}`}>
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} className={linkClass} onClick={onClose}>
                    <span>{item.label}</span>
                    {item.badge === 'pending' && pendingCount > 0 && (
                      <span className="navBadge" aria-label={`${pendingCount} pending friend ${pendingCount === 1 ? 'request' : 'requests'}`}>{pendingCount}</span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}

        <div className="navFooter">
          <button type="button" className="navFooterButton" onClick={onToggleTheme} aria-pressed={isDark}>
            {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          </button>
          <button type="button" className="navFooterButton" onClick={() => { onClose(); signOut(auth); }}>
            Log out
          </button>
        </div>
      </nav>
    </div>
  );
}

export function Header() {
  const [isDark, setIsDark] = React.useState(document.body.classList.contains('dark-mode'));
  const [menuOpen, setMenuOpen] = React.useState(false);
  const pendingCount = usePendingRequests();
  const location = useLocation();
  const navigate = useNavigate();
  const closeMenu = React.useCallback(() => setMenuOpen(false), []);

  const toggleTheme = () => {
    const next = !document.body.classList.contains('dark-mode');
    document.body.classList.toggle('dark-mode', next);
    try { localStorage.setItem('theme', next ? 'dark' : 'light'); } catch (e) { /* private browsing */ }
    setIsDark(next);
  };

  const signedIn = Boolean(auth.currentUser);
  const isHome = location.pathname === '/' || !signedIn;
  const isForm = location.pathname === '/add-book' || location.pathname.startsWith('/edit-book/');

  let backText = 'Back';
  let backDestination = '';
  if (isForm) {
    backText = 'Cancel';
  } else if (location.pathname.startsWith('/book/')) {
    const fromPath = location.state?.from || '';
    const match = BACK_TARGETS.find(([path]) => fromPath.includes(path));
    if (match) backDestination = match[1];
    else if (fromPath === '/') backDestination = 'Home';
  }

  // Opened from a shared link or a refresh, there is no earlier page to go back to.
  const goBack = () => {
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate('/');
  };

  const menuButton = (
    <button
      type="button"
      className="menuToggleButton"
      onClick={() => setMenuOpen(true)}
      aria-label={pendingCount > 0 ? `Open menu, ${pendingCount} pending friend ${pendingCount === 1 ? 'request' : 'requests'}` : 'Open menu'}
      aria-expanded={menuOpen}
      aria-controls="site-menu"
    >
      <MenuIcon />
      {pendingCount > 0 && <span className="menuDot" aria-hidden="true" />}
    </button>
  );

  return (
    <header className={`siteHeader ${isHome ? 'isHome' : 'isCompact'}`}>
      {menuOpen && <NavDrawer onClose={closeMenu} pendingCount={pendingCount} isDark={isDark} onToggleTheme={toggleTheme} />}

      {isHome ? (
        <>
          <div className="titleRow">
            <Crest />
            <Link to="/" className="titleLink"><h1>Benedict Library</h1></Link>
            <Crest />
          </div>
          <div className="studyKicker">Private Library</div>
          {signedIn && <div className="headerControlsRow">{menuButton}</div>}
        </>
      ) : (
        <div className="compactBar">
          <div className="compactBarStart">
            {menuButton}
            <button type="button" className="headerBackLink" onClick={goBack}>
              <BackIcon />
              <span>{backText}{backDestination && <span className="backDestination"> to {backDestination}</span>}</span>
            </button>
          </div>
          <Link to="/" className="compactTitle" aria-label="Benedict Library, home">
            <Crest />
            <span>Benedict Library</span>
            <Crest />
          </Link>
          <div className="compactBarEnd" />
        </div>
      )}
    </header>
  );
}

export function Shell({ children }) {
  return (
    <div className="page">
      <a href="#main" className="skipLink">Skip to content</a>
      <Header />
      <main id="main">{children}</main>
    </div>
  );
}

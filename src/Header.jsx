import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { signOut } from 'firebase/auth'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { auth, db } from './firebase'
import { BackIcon, DeskIcon, LibraryIcon, PeopleIcon, PlusIcon, ReadingIcon, SettingsIcon } from './ui'

/*
 * The four rooms. One list drives the room bar, the tabs inside each room and the
 * "which room am I in" highlight, so a section has the same name everywhere it appears.
 * A tab with `paths` covers several addresses (Books = Stacks, Archives and Catalog).
 */
export const ROOMS = [
  { id: 'desk', label: 'Desk', Icon: DeskIcon, tabs: [] },
  {
    id: 'library',
    label: 'Library',
    Icon: LibraryIcon,
    tabs: [
      { to: '/stacks', label: 'Books', paths: ['/stacks', '/archives', '/catalog'] },
      { to: '/series', label: 'Series' },
      { to: '/wishlist', label: 'Wishlist' },
      { to: '/departures', label: 'Departures' },
    ],
  },
  {
    id: 'reading',
    label: 'Reading',
    Icon: ReadingIcon,
    tabs: [
      { to: '/queue', label: 'Queue' },
      { to: '/annals', label: 'Annals' },
      { to: '/challenge', label: 'Challenge' },
      { to: '/commonplace', label: 'Commonplace' },
      { to: '/insights', label: 'Insights' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    Icon: PeopleIcon,
    tabs: [
      { to: '/circulation', label: 'Circulation Desk' },
      { to: '/friends', label: 'Friends', badge: 'pending' },
    ],
  },
];

/* The three views of the Books tab, shown as a switch on each of those pages. */
export const BOOK_VIEWS = [
  { to: '/stacks', label: 'Physical' },
  { to: '/archives', label: 'Digital' },
  { to: '/catalog', label: 'Everything' },
];

/* "Back to the Stacks" reads better than a bare "Back" when we know where the book was opened from. */
const BACK_TARGETS = [
  ['/stacks', 'the Stacks'],
  ['/archives', 'the Archives'],
  ['/catalog', 'the Catalog'],
  ['/series', 'Series'],
  ['/wishlist', 'the Wishlist'],
  ['/departures', 'Departures'],
  ['/queue', 'the Queue'],
  ['/annals', 'the Annals'],
  ['/challenge', 'the Challenge'],
  ['/commonplace', 'Commonplace'],
  ['/circulation', 'Circulation'],
];

const tabPaths = (tab) => tab.paths || [tab.to];

function findTab(pathname) {
  for (const room of ROOMS) {
    const tab = room.tabs.find((t) => tabPaths(t).includes(pathname));
    if (tab) return { room, tab };
  }
  return null;
}

/** Where the current address sits: which room, which tab (if any), and what kind of page it is. */
function locate(pathname, fromPath) {
  if (pathname === '/') return { room: ROOMS[0], tab: null, kind: 'home' };
  const found = findTab(pathname);
  if (found) return { ...found, kind: 'tab' };
  if (pathname === '/add-book' || pathname.startsWith('/edit-book/')) return { room: null, tab: null, kind: 'form' };
  if (pathname.startsWith('/friends/')) return { room: ROOMS[3], tab: null, kind: 'detail' };
  if (pathname.startsWith('/book/')) {
    // A book opened from the Queue still belongs to Reading; from the Desk, to the Desk.
    const origin = fromPath === '/' ? { room: ROOMS[0] } : findTab(fromPath || '');
    return { room: origin ? origin.room : ROOMS[1], tab: null, kind: 'detail' };
  }
  return { room: null, tab: null, kind: 'other' };
}

/* Remember, for this browser tab only, where you last were in each room and in Books. */
function recall(key, allowed, fallback) {
  try {
    const saved = sessionStorage.getItem(key);
    return saved && allowed.includes(saved) ? saved : fallback;
  } catch (e) { return fallback; }
}
function remember(key, value) {
  try { sessionStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
}
const tabHref = (tab) => (tab.paths ? recall(`nav.tab.${tab.to}`, tab.paths, tab.to) : tab.to);
function roomHref(room, here) {
  if (room.tabs.length === 0) return '/';
  const first = tabHref(room.tabs[0]);
  // Tapping the room you are already in takes you back to its first tab.
  if (here.room === room) return first;
  return recall(`nav.room.${room.id}`, room.tabs.flatMap(tabPaths), first);
}

function useNavPlace() {
  const location = useLocation();
  const fromPath = location.state?.from || '';
  const here = React.useMemo(() => locate(location.pathname, fromPath), [location.pathname, fromPath]);
  React.useEffect(() => {
    if (here.kind !== 'tab') return;
    remember(`nav.room.${here.room.id}`, location.pathname);
    if (here.tab.paths) remember(`nav.tab.${here.tab.to}`, location.pathname);
  }, [here, location.pathname]);
  return here;
}

/* True on phones and small tablets, where the rooms sit in a bar along the bottom. Matches the 820px rule in styles.css. */
const NARROW = '(max-width: 820px)';
function useNarrow() {
  const [narrow, setNarrow] = React.useState(() => window.matchMedia(NARROW).matches);
  React.useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function useTheme() {
  const [isDark, setIsDark] = React.useState(document.body.classList.contains('dark-mode'));
  const toggleTheme = () => {
    const next = !document.body.classList.contains('dark-mode');
    document.body.classList.toggle('dark-mode', next);
    try { localStorage.setItem('theme', next ? 'dark' : 'light'); } catch (e) { /* private browsing */ }
    setIsDark(next);
  };
  return [isDark, toggleTheme];
}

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

const pendingLabel = (n) => `${n} pending friend ${n === 1 ? 'request' : 'requests'}`;

/* The four rooms. Shown as a row in the header on wide screens and as a bar along the bottom on phones. */
function RoomNav({ here, pendingCount, className }) {
  return (
    <nav className={className} aria-label="Rooms">
      {ROOMS.map((room) => {
        const active = here.room === room;
        const showBadge = room.id === 'people' && pendingCount > 0;
        return (
          <Link
            key={room.id}
            to={roomHref(room, here)}
            className={`roomLink${active ? ' active' : ''}`}
            aria-current={active ? (here.kind === 'detail' ? 'true' : 'page') : undefined}
          >
            <span className="roomIcon"><room.Icon />{showBadge && <span className="roomDot" aria-hidden="true" />}</span>
            <span className="roomLabel">{room.label}</span>
            {showBadge && <span className="navBadge roomCount" aria-hidden="true">{pendingCount}</span>}
            {showBadge && <span className="srOnly">, {pendingLabel(pendingCount)}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/* The sections inside the current room. */
export function RoomTabs({ here, pendingCount }) {
  const rowRef = React.useRef(null);
  const tabs = here.kind === 'tab' ? here.room.tabs : [];

  // On a narrow phone the row can scroll sideways: keep the current tab in view
  // and fade whichever edge has more tabs hiding behind it.
  React.useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const current = row.querySelector('[aria-current="page"]');
    if (current && row.scrollWidth > row.clientWidth) {
      row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
    }
    const mark = () => {
      const more = row.scrollWidth - row.clientWidth - row.scrollLeft;
      row.dataset.fade = `${row.scrollLeft > 4 ? 'start' : ''}${more > 4 ? 'end' : ''}`;
    };
    mark();
    row.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    return () => {
      row.removeEventListener('scroll', mark);
      window.removeEventListener('resize', mark);
    };
  }, [here]);

  if (tabs.length < 2) return null;
  return (
    <nav className="roomTabs" aria-label={`${here.room.label} sections`} ref={rowRef}>
      {tabs.map((tab) => {
        const active = tab === here.tab;
        return (
          <Link key={tab.to} to={tabHref(tab)} className={`roomTab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
            {tab.label}
            {tab.badge === 'pending' && pendingCount > 0 && <span className="navBadge" aria-hidden="true">{pendingCount}</span>}
            {tab.badge === 'pending' && pendingCount > 0 && <span className="srOnly">, {pendingLabel(pendingCount)}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/* Physical / Digital / Everything, shown beside the title on the three Books pages. */
export function BooksSwitch() {
  const { pathname } = useLocation();
  return (
    <nav className="segmented" aria-label="Which books to show">
      {BOOK_VIEWS.map((view) => (
        <Link key={view.to} to={view.to} className={pathname === view.to ? 'active' : ''} aria-current={pathname === view.to ? 'page' : undefined}>
          {view.label}
        </Link>
      ))}
    </nav>
  );
}

/* Appearance and account, tucked behind one button. */
function SettingsMenu() {
  const [open, setOpen] = React.useState(false);
  const [isDark, toggleTheme] = useTheme();
  const wrapRef = React.useRef(null);
  const buttonRef = React.useRef(null);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const email = auth.currentUser?.email;
  return (
    <div className="settingsMenu" ref={wrapRef}>
      <button
        type="button"
        ref={buttonRef}
        className="iconButton headerIconButton"
        aria-label="Settings"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <SettingsIcon />
      </button>
      {open && (
        <div className="settingsPanel">
          {email && <div className="settingsAccount">Signed in as <strong>{email}</strong></div>}
          <button type="button" className="settingsItem" onClick={toggleTheme} aria-pressed={isDark}>
            {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          </button>
          <button type="button" className="settingsItem" onClick={() => { setOpen(false); signOut(auth); }}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

/* On phones the header is only the masthead, so appearance and account sit at the foot of the Desk. */
export function DeskSettings() {
  const narrow = useNarrow();
  const [isDark, toggleTheme] = useTheme();
  const email = auth.currentUser?.email;
  if (!narrow || !auth.currentUser) return null;
  return (
    <section className="deskSettings" aria-label="Settings">
      {email && <p className="deskSettingsWho">Signed in as <strong>{email}</strong></p>}
      <div className="deskSettingsActions">
        <button type="button" className="btn btnQuiet btnSmall" onClick={toggleTheme} aria-pressed={isDark}>
          {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        </button>
        <button type="button" className="btn btnQuiet btnSmall" onClick={() => signOut(auth)}>Log out</button>
      </div>
    </section>
  );
}

/* On phones, Add a Book lives in the Library beside the page title. Wide screens keep it in the header. */
export function AddBookLink() {
  const narrow = useNarrow();
  if (!narrow) return null;
  return (
    <Link to="/add-book" className="btn btnPrimary btnSmall addBookInline">
      <PlusIcon />
      Add a Book
    </Link>
  );
}

function HeaderActions({ showAdd }) {
  return (
    <div className="headerActions">
      {showAdd && (
        <Link to="/add-book" className="btn btnPrimary btnSmall addBookButton" aria-label="Add a Book">
          <PlusIcon />
          <span className="addBookLabel" aria-hidden="true">Add a Book</span>
        </Link>
      )}
      <SettingsMenu />
    </div>
  );
}

/* Rooms and their tabs are places you switch between; only pages opened from them need a way back. */
function BackButton({ here }) {
  const location = useLocation();
  const navigate = useNavigate();

  let backText = 'Back';
  let backDestination = '';
  if (here.kind === 'form') {
    backText = 'Cancel';
  } else if (location.pathname.startsWith('/book/')) {
    const fromPath = location.state?.from || '';
    const match = BACK_TARGETS.find(([path]) => fromPath.includes(path));
    if (match) backDestination = match[1];
    else if (fromPath === '/') backDestination = 'the Desk';
  }

  // Opened from a shared link or a refresh, there is no earlier page to go back to.
  const goBack = () => {
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate('/');
  };

  return (
    <button type="button" className="headerBackLink" onClick={goBack}>
      <BackIcon />
      <span>{backText}{backDestination && <span className="backDestination"> to {backDestination}</span>}</span>
    </button>
  );
}

function Header({ here, pendingCount, narrow }) {
  const location = useLocation();
  const signedIn = Boolean(auth.currentUser);
  const isHome = location.pathname === '/' || !signedIn;
  const showBack = here.kind === 'detail' || here.kind === 'form';

  // Phones show the same masthead on every page: the rooms are in the bar at the bottom.
  if (isHome || narrow) {
    return (
      <header className="siteHeader isHome">
        <div className="titleRow">
          <Crest />
          <Link to="/" className="titleLink"><h1>Benedict Library</h1></Link>
          <Crest />
        </div>
        <div className="studyKicker">Private Library</div>
        {signedIn && !narrow && (
          <div className="homeBar">
            <RoomNav here={here} pendingCount={pendingCount} className="roomNav" />
            <HeaderActions showAdd />
          </div>
        )}
      </header>
    );
  }

  return (
    <header className="siteHeader isCompact">
      <div className="compactBar">
        <div className="compactBarStart">
          {showBack && <BackButton here={here} />}
          <Link to="/" className={`compactTitle${showBack ? ' besideBack' : ''}`} aria-label="Benedict Library, home">
            <Crest />
            <span>Benedict Library</span>
            <Crest />
          </Link>
        </div>
        <RoomNav here={here} pendingCount={pendingCount} className="roomNav" />
        <HeaderActions showAdd={here.kind !== 'form'} />
      </div>
    </header>
  );
}

export function Shell({ children }) {
  const here = useNavPlace();
  const pendingCount = usePendingRequests();
  const narrow = useNarrow();
  const signedIn = Boolean(auth.currentUser);
  // A form is one focused task with its own Save bar, so the room bar steps aside there.
  const showRoomBar = signedIn && here.kind !== 'form';
  const showBackRow = signedIn && narrow && (here.kind === 'detail' || here.kind === 'form');
  return (
    <div className={`page${showRoomBar ? ' hasRoomBar' : ''}`}>
      <a href="#main" className="skipLink">Skip to content</a>
      <Header here={here} pendingCount={pendingCount} narrow={narrow} />
      {signedIn && <RoomTabs here={here} pendingCount={pendingCount} />}
      {showBackRow && <div className="backRow"><BackButton here={here} /></div>}
      <main id="main">{children}</main>
      {showRoomBar && <RoomNav here={here} pendingCount={pendingCount} className="roomBar" />}
    </div>
  );
}

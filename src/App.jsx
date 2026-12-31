import React from 'react'
import { BrowserRouter, Routes, Route, Link, useParams, useNavigate, useLocation } from 'react-router-dom'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/cormorant-garamond/latin-400-italic.css'
import '@fontsource/cormorant-garamond/latin-500.css'
import '@fontsource/cormorant-garamond/latin-700.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-400-italic.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-700.css'
import './styles.css'

// Apply dark-mode theme immediately upon load to prevent bright-screen flashing
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('theme') === 'dark') {
    document.body.classList.add('dark-mode');
  }
} catch (e) {}

import { auth, db } from './firebase'
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth'
import { collection, onSnapshot, query, writeBatch, doc, updateDoc, setDoc, where, getDoc, deleteDoc, addDoc } from 'firebase/firestore'
import BookForm from './BookForm'
import { AddBookLink, BooksSwitch, DeskSettings, Shell } from './Header'
import { formatDate, todayISO, toDate, yearOf, dateValue } from './dates'
import { BookCover, Stars, UIHost, notify, confirmDialog, plural, pressable, ChevronUpIcon, ChevronDownIcon } from './ui'

export { formatDate }

const BookContext = React.createContext({ stacks:[], archives:[], departures:[], queue:[], recent:[], allBooks:[], challengeGoal: 20, challengeGoalLoading: true });
export function useLibrary() { return React.useContext(BookContext); }

function Home() { 
  const { stacks, archives, departures, queue, recent, allBooks, challengeGoal } = useLibrary();
  // The desk shows the most recently started book; any others in progress are listed beneath it.
  const inProgress = allBooks.filter(b => b.status === 'Currently Reading').sort((a, b) => dateValue(b.startedAt) - dateValue(a.startedAt));
  const currentlyReading = inProgress[0];
  const alsoReading = inProgress.slice(1);
  const annals = allBooks.filter(b => b.finishedAt).sort((a,b) => dateValue(b.finishedAt) - dateValue(a.finishedAt)).slice(0, 8);
  const homeAnnalsGrouped = annals.reduce((acc, b) => { const y = yearOf(b.finishedAt); acc[y] = acc[y] || []; acc[y].push(b); return acc; }, {});
  const onLoan = stacks.filter(b => b.status === 'On Loan');
  const recentDepartures = [...departures].sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0, 3);
  
  const [quickPage, setQuickPage] = React.useState('');
  const [isEditingPage, setIsEditingPage] = React.useState(false);

  const handleQuickPageUpdate = async (e) => {
    e.preventDefault();
    if (!currentlyReading || !currentlyReading.id || !quickPage.toString().trim()) return;
    const newPage = parseInt(quickPage, 10);
    if (isNaN(newPage) || newPage < 0) return notify('Enter a valid page number.', 'error');

    // Find the total pages from any book copy with the same title
    const sameTitleBooks = allBooks.filter(b => b.title === currentlyReading.title);
    const bookWithTotal = sameTitleBooks.find(b => parseInt(b.totalPages, 10) > 0);
    const totalP = bookWithTotal ? parseInt(bookWithTotal.totalPages, 10) : (parseInt(currentlyReading.totalPages, 10) || 0);

    const updatedFields = {
      currentPage: newPage
    };

    let markFinished = false;
    if (totalP > 0 && newPage >= totalP) {
      const confirmCompletion = await confirmDialog({ title: 'Mark as finished?', message: `You reached page ${newPage} of ${totalP} in "${currentlyReading.title}".`, confirmLabel: 'Mark finished', cancelLabel: 'Not yet' });
      if (confirmCompletion) {
        markFinished = true;
        updatedFields.status = 'Owned';
        updatedFields.inQueue = false;
        updatedFields.finishedAt = todayISO();
      }
    }

    // Update all book copies with the same title to keep them perfectly in sync
    const batch = writeBatch(db);
    sameTitleBooks.forEach(b => {
      const fields = { currentPage: newPage };
      if (markFinished) {
        fields.status = 'Owned';
        fields.inQueue = false;
        fields.finishedAt = todayISO();
      }
      batch.update(doc(db, 'books', b.id), fields);
    });
    await batch.commit();

    setQuickPage('');
    setIsEditingPage(false);
  };

  const handleFinishCurrentlyReading = async () => {
    if (!currentlyReading) return;
    const confirmCompletion = await confirmDialog({ title: 'Mark as finished?', message: `"${currentlyReading.title}" will move from the desk to your Annals.`, confirmLabel: 'Mark finished' });
    if (!confirmCompletion) return;

    const batch = writeBatch(db);
    const sameTitleBooks = allBooks.filter(b => b.title === currentlyReading.title);
    
    // Find the total pages from any book copy with the same title to set the current page to the end
    const bookWithTotal = sameTitleBooks.find(b => parseInt(b.totalPages, 10) > 0);
    const totalP = bookWithTotal ? bookWithTotal.totalPages : (currentlyReading.totalPages || '');

    sameTitleBooks.forEach(b => {
      const fields = {
        status: 'Owned',
        inQueue: false,
        finishedAt: todayISO()
      };
      if (totalP) {
        fields.currentPage = totalP;
      }
      batch.update(doc(db, 'books', b.id), fields);
    });
    await batch.commit();
    setQuickPage('');
    setIsEditingPage(false);
  };

  let progressPct = 0;
  let hasProgress = false;
  let displayTotalPages = '';
  let displayCurrentPage = '';
  let displaySeries = '';
  let displaySeriesNumber = '';

  if (currentlyReading) {
    const sameTitleBooks = allBooks.filter(b => b.title === currentlyReading.title);
    const bookWithTotal = sameTitleBooks.find(b => parseInt(b.totalPages, 10) > 0);
    const bookWithSeries = sameTitleBooks.find(b => b.series && b.series.trim());
    
    displayTotalPages = bookWithTotal ? bookWithTotal.totalPages : (currentlyReading.totalPages || '');
    displayCurrentPage = currentlyReading.currentPage || '';
    displaySeries = bookWithSeries ? bookWithSeries.series : (currentlyReading.series || '');
    displaySeriesNumber = bookWithSeries ? bookWithSeries.seriesNumber : (currentlyReading.seriesNumber || '');

    const cur = parseInt(displayCurrentPage, 10) || 0;
    const tot = parseInt(displayTotalPages, 10) || 0;
    if (tot > 0) {
      progressPct = Math.min(100, Math.max(0, Math.round((cur / tot) * 1000) / 10));
      hasProgress = true;
    }
  }

  const recentSessions = currentlyReading && Array.isArray(currentlyReading.readingSessions)
    ? [...currentlyReading.readingSessions].sort((a,b) => dateValue(b.date) - dateValue(a.date)).slice(0, 2)
    : [];

  return (<Shell>
  <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '24px 20px', width: '100%' }}>
    <div style={{ textAlign: 'center', width: '100%' }}>
      <div className="kicker" style={{ textAlign: 'center', margin: '0 0 4px 0' }}>On the Desk</div>
    </div>
    
    {!currentlyReading ? (
      <div style={{ textAlign: 'center', color: 'var(--muted)', fontStyle: 'italic' }}>Nothing currently on the desk</div>
    ) : (
      <div className="deskContainer">
        
        {/* Left Column: Book cover, name, Series (optional) & Author */}
        <div className="deskLeftCol">
          <BookCover label={currentlyReading.title} coverUrl={currentlyReading.coverUrl} />
          <div className="deskLeftColText">
            <h2 style={{ fontSize: '28px', margin: '0 0 4px 0', fontWeight: 'bold', fontFamily: 'var(--font-display)', color: 'var(--ink)', lineHeight: '1.15' }}>{currentlyReading.title}</h2>
            {displaySeries && (
              <div style={{ fontSize: '13px', color: 'var(--blue)', fontStyle: 'italic', margin: '2px 0 4px 0' }}>
                <strong>{displaySeries}</strong>{displaySeriesNumber ? ` · Book ${displaySeriesNumber}` : ''}
              </div>
            )}
            <div className="author" style={{ fontSize: '13px', color: 'var(--muted)', marginTop: '4px' }}>{currentlyReading.author}</div>
          </div>
        </div>

        {/* Right Column: Progress bar & Buttons */}
        <div className="deskRightCol">
          {isEditingPage ? (
            <form onSubmit={handleQuickPageUpdate} className="deskPageForm">
              <label htmlFor="desk-page" className="srOnly">Current page</label>
              <input
                id="desk-page"
                type="number"
                inputMode="numeric"
                className="textInput deskPageInput"
                value={quickPage}
                onChange={e => setQuickPage(e.target.value)}
                placeholder="Page"
                min="0"
                max={displayTotalPages || undefined}
                autoFocus
              />
              <button type="submit" className="btn btnPrimary btnSmall">Save</button>
              <button type="button" onClick={handleFinishCurrentlyReading} className="btn btnQuiet btnSmall">Finished</button>
              <button type="button" onClick={() => { setIsEditingPage(false); setQuickPage(''); }} className="btn btnQuiet btnSmall">Cancel</button>
            </form>
          ) : (
            <>
              <div className="bookProgressBlock" style={{ padding: '10px 12px', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {hasProgress ? (
                  <>
                    <div className="progressLine" style={{ fontSize: '13px', color: 'var(--ink)' }}>
                      <span>Page <strong>{displayCurrentPage || 0}</strong> of <strong>{displayTotalPages}</strong></span>
                      <strong style={{ color: 'var(--blue)' }}>{progressPct}%</strong>
                    </div>
                    <div className="progressBarBg" style={{ height: '6px', borderRadius: '3px', overflow: 'hidden' }} role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPct)}>
                      <div className="progressBarFill" style={{ width: `${progressPct}%`, height: '100%', transition: 'width 0.4s ease' }} />
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: '13px', color: 'var(--muted)' }}>
                    {displayCurrentPage ? <>On page <strong>{displayCurrentPage}</strong>. </> : null}Add a page count to this book to track progress.
                  </div>
                )}
              </div>
              <div className="deskActions">
                <button
                  type="button"
                  className="btn btnPrimary btnSmall"
                  onClick={() => {
                    setQuickPage(displayCurrentPage || '');
                    setIsEditingPage(true);
                  }}
                >
                  Update page
                </button>
                <Link to={`/book/${currentlyReading.id}`} state={{ from: '/' }} className="btn btnQuiet btnSmall">Open book</Link>
              </div>
            </>
          )}
        </div>

      </div>
    )}

    {alsoReading.length > 0 && (
      <p className="alsoReading">
        Also reading:{' '}
        {alsoReading.map((b, i) => (
          <React.Fragment key={b.id}>{i > 0 && ', '}<Link to={`/book/${b.id}`} state={{ from: '/' }}>{b.title}</Link></React.Fragment>
        ))}
      </p>
    )}

    {currentlyReading && recentSessions.length > 0 && (
      <div className="deskReflections" style={{ paddingTop: '12px', width: '100%', maxWidth: '800px', margin: '8px auto 0 auto', textAlign: 'left' }}>
        <div className="reflectionTitle" style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '1.2px', marginBottom: '8px', fontFamily: 'var(--font-body)', fontWeight: 'bold' }}>Latest reflections</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {recentSessions.map((s, idx) => (
            <div key={idx} className="reflectionText" style={{ fontSize: '14px', fontStyle: 'italic', lineHeight: '1.45' }}>
              <strong>p. {s.page}</strong> ({formatDate(s.date, { month: 'short', day: 'numeric' })}): "{s.notes}"
            </div>
          ))}
        </div>
      </div>
    )}
  </section>
  <section className="plaqueGrid">
    <Link to="/stacks" className="plaque linkCard">
      <h3>The Stacks</h3>
      <div className="count">{plural(stacks.length, 'Physical Volume')}</div>
      <p>Active physical holdings, on shelves or on loan.</p>
    </Link>
    <Link to="/archives" className="plaque linkCard">
      <h3>The Archives</h3>
      <div className="count">{plural(archives.length, 'Digital Volume')}</div>
      <p>Cataloged ebooks and audiobooks.</p>
    </Link>
    <Link to="/challenge" className="plaque linkCard" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
      <h3>The Challenge</h3>
      {(() => {
        const currentYear = new Date().getFullYear();
        const completedThisYear = allBooks.filter(b => {
          if (!b.finishedAt) return false;
          const finishYear = yearOf(b.finishedAt);
          return finishYear === currentYear;
        });
        const completedCount = completedThisYear.length;
        const totalPagesRead = completedThisYear.reduce((sum, b) => {
          const pages = parseInt(b.totalPages, 10);
          return isNaN(pages) ? sum : sum + pages;
        }, 0);
        const pct = challengeGoal > 0 ? Math.min(100, Math.round((completedCount / challengeGoal) * 100)) : 0;
        
        const r = 20;
        const circ = r * 2 * Math.PI;
        const offset = circ - (pct / 100) * circ;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px', width: '100%', justifyContent: 'center' }}>
            <div style={{ position: 'relative', width: '40px', height: '40px', flexShrink: 0 }}>
              <svg height="40" width="40" style={{ transform: 'rotate(-90deg)', overflow: 'visible' }}>
                <circle stroke="rgba(0,0,0,0.06)" fill="transparent" strokeWidth="3" r={r} cx="20" cy="20" />
                <circle stroke="var(--blue)" fill="transparent" strokeWidth="3" strokeDasharray={`${circ} ${circ}`} style={{ strokeDashoffset: offset, transition: 'stroke-dashoffset 0.35s' }} strokeLinecap="round" r={r} cx="20" cy="20" />
              </svg>
              <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 'bold', color: 'var(--blue)' }}>{pct}%</div>
            </div>
            <div style={{ textAlign: 'left' }}>
              <div className="count" style={{ fontSize: '13px', margin: 0, whiteSpace: 'nowrap' }}>{completedCount} / {challengeGoal} Finished</div>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>{plural(totalPagesRead, 'page')} read</p>
            </div>
          </div>
        );
      })()}
    </Link>
  </section>
  <section className="middleGrid">
    <div className="panel">
      <div className="panelHeading">
        <h3>Recently Cataloged</h3>
        <Link to="/catalog" className="panelMore">The Catalog</Link>
      </div>
      {recent.length === 0 && <p className="pageSubtitle">Nothing cataloged yet. <Link to="/add-book" className="panelMore">Add a book</Link></p>}
      <div className="coverRow">
        {recent.map((b) => (
          <Link key={b.id} to={`/book/${b.id}`} state={{ from: '/' }} className="mini coverLink" title={b.title}>
            <BookCover label={b.title} coverUrl={b.coverUrl} small />
          </Link>
        ))}
      </div>
      <div className="panelHeading queueTitle">
        <h3>The Reading Queue</h3>
        <Link to="/queue" className="panelMore">{queue.length > 5 ? `All ${queue.length}` : 'Open queue'}</Link>
      </div>
      {queue.length === 0 && <p className="pageSubtitle">Your queue is empty.</p>}
      <div className="coverRow">
        {queue.slice(0, 5).map((b) => (
          <Link key={b.id} to={`/book/${b.id}`} state={{ from: '/' }} className="mini coverLink" title={b.title}>
            <BookCover label={b.title} coverUrl={b.coverUrl} small />
          </Link>
        ))}
      </div>
    </div>
    <div className="panel timeline">
      <div className="panelHeading">
        <h3>The Reading Annals</h3>
        <Link to="/annals" className="panelMore">Full history</Link>
      </div>
      {annals.length === 0 ? (
        <p className="pageSubtitle">No finished books yet.</p>
      ) : (
        Object.entries(homeAnnalsGrouped).sort((a,b) => b[0] - a[0]).map(([year, books]) => (
          <div key={year} style={{ marginBottom: '12px' }}>
            <div className="year" style={{ marginBottom: '6px' }}>{year}</div>
            {books.map(b => (
              <Link key={b.id} to={`/book/${b.id}`} state={{ from: '/' }} className="entry entryLink">
                <span>{b.title}</span>
                <span className="entryDate">{formatDate(b.finishedAt, { month: 'short', day: 'numeric' })}</span>
              </Link>
            ))}
          </div>
        ))
      )}
    </div>
  </section>
  <section className="bottomGrid">
    <div className="panel">
      <div className="panelHeading">
        <h3>The Circulation Desk</h3>
        <Link to="/circulation" className="panelMore">All loans</Link>
      </div>
      {onLoan.length === 0 ? <p className="pageSubtitle">No books currently on loan.</p> : onLoan.map(b => (
        <Link key={b.id || b.title} to={`/book/${b.id}`} state={{ from: '/' }} className="bookCard">
          <BookCover label={b.title} coverUrl={b.coverUrl} small />
          <div>
            <h4>{b.title}</h4>
            <p>{b.author}</p>
            <div className="tags">
              <span className="tag-loan">On loan to {b.borrower || 'someone'}</span>
              {b.dueAt && <span>Due {formatDate(b.dueAt, { month: 'short', day: 'numeric' })}</span>}
            </div>
          </div>
        </Link>
      ))}
    </div>
    <div className="panel">
      <div className="panelHeading">
        <h3>The Ledger of Departures</h3>
        <Link to="/departures" className="panelMore">All departures</Link>
      </div>
      {recentDepartures.length === 0 && <p className="pageSubtitle">No departed books.</p>}
      {recentDepartures.map(d => (
        <Link key={d.id || d.title} to={`/book/${d.id}`} state={{ from: '/' }} className="bookCard">
          <BookCover label={d.title} coverUrl={d.coverUrl} small muted />
          <div>
            <h4>{d.title}</h4>
            <p>{d.author}</p>
            <div className="tags"><span>{d.status}</span></div>
          </div>
        </Link>
      ))}
    </div>
  </section>
  <DeskSettings />
  <footer className="footerLinks" style={{ marginTop: '32px', padding: '16px 0', borderTop: '1px dashed var(--line)', width: '100%', textAlign: 'center', fontSize: '13px', color: 'var(--muted)', fontFamily: 'var(--font-body)' }}>
    © {new Date().getFullYear()} Benedict Library
  </footer>
</Shell>) }

/* ---------- Sorting shared by every book list ---------- */

const SORT_OPTIONS = [
  { id: 'title', label: 'Title, A to Z' },
  { id: 'author', label: 'Author, A to Z' },
  { id: 'recent', label: 'Recently added' },
  { id: 'rating', label: 'Highest rated' },
];
const sortableTitle = (b) => (b.title || '').trim().replace(/^(the|a|an)\s+/i, '').toLowerCase();
const sortableAuthor = (b) => {
  const parts = (b.author || '').trim().toLowerCase().split(/\s+/);
  return `${parts[parts.length - 1] || ''} ${parts.slice(0, -1).join(' ')}`;
};
const addedValue = (b) => b.createdAt?.toMillis?.() || dateValue(b.addedAt) || 0;
function sortBooks(list, sortId) {
  const byTitle = (a, b) => sortableTitle(a).localeCompare(sortableTitle(b));
  const sorted = [...list];
  if (sortId === 'author') sorted.sort((a, b) => sortableAuthor(a).localeCompare(sortableAuthor(b)) || byTitle(a, b));
  else if (sortId === 'recent') sorted.sort((a, b) => addedValue(b) - addedValue(a) || byTitle(a, b));
  else if (sortId === 'rating') sorted.sort((a, b) => (b.rating || 0) - (a.rating || 0) || byTitle(a, b));
  else sorted.sort(byTitle);
  return sorted;
}
/** Remembers a list's search, filter and sort while the tab is open, so "Back" returns to the same view. */
function useListState(key, initial) {
  const storageKey = `list:${key}`;
  const [value, setValue] = React.useState(() => {
    try { return { ...initial, ...JSON.parse(sessionStorage.getItem(storageKey) || '{}') }; } catch (e) { return initial; }
  });
  const update = (patch) => setValue(prev => {
    const next = { ...prev, ...patch };
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch (e) { /* storage unavailable */ }
    return next;
  });
  return [value, update];
}
function SortSelect({ value, onChange }) {
  return (
    <select className="selectField" aria-label="Sort by" value={value} onChange={e => onChange(e.target.value)}>
      {SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

function BookCard({ item }) {
  const location = useLocation();

  let cardProgress = null;
  const cur = parseInt(item.currentPage, 10);
  const tot = parseInt(item.totalPages, 10);
  if (item.status === 'Currently Reading' && !isNaN(cur) && !isNaN(tot) && tot > 0) {
    const pct = Math.min(100, Math.max(0, Math.round((cur / tot) * 100)));
    cardProgress = (
      <div style={{ marginTop: '8px', width: '100%', maxWidth: '220px' }}>
        <div className="progressLine" style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '3px' }}>
          <span>Currently reading</span>
          <span>{pct}%</span>
        </div>
        <div className="progressBarBg" style={{ height: '4px', borderRadius: '2px', overflow: 'hidden', borderWidth: 0 }}>
          <div className="progressBarFill" style={{ width: `${pct}%`, height: '100%' }} />
        </div>
      </div>
    );
  }

  return (
    <Link to={`/book/${item.id}`} state={{ from: location.pathname }} className="detailCard">
      <div className="detailCover"><BookCover label={item.title} coverUrl={item.coverUrl} small /></div>
      <div className="detailMeta">
        <div className="detailTitleRow">
          <h4>{item.title}</h4>
          <Stars rating={item.rating} />
        </div>
        <div className="author">{item.author}</div>
        <div className="tags">
          {item.status === 'On Loan' && item.borrower && <span className="tag-loan">On loan to {item.borrower}{item.dueAt ? `, due ${formatDate(item.dueAt, { month: 'short', day: 'numeric' })}` : ''}</span>}
          {item.status === 'Wishlist' && <span className="tag-wishlist">Wishlist{item.price ? ` (${item.price})` : ''}</span>}
          {item.series && <span className="tag-series">{item.series}{item.seriesNumber ? ` #${item.seriesNumber}` : ''}</span>}
          {(item.tags||[]).map(t => <span key={t}>{t}</span>)}
        </div>
        {cardProgress}
      </div>
    </Link>
  );
}

/**
 * A searchable, sortable list of books.
 * `stats` are the tiles above the list: one with a `test` function is a filter button,
 * one without is a plain figure.
 */
function InventoryPage({ title, subtitle, items, stats = [], noun = 'volume', emptyText, booksSwitch = false }) {
  const [view, setView] = useListState(title, { query: '', filter: 'all', sort: 'title' });
  const activeStat = stats.find(s => s.id === view.filter && s.test);
  const q = view.query.trim().toLowerCase();
  const filtered = sortBooks(
    items
      .filter(i => !activeStat || activeStat.test(i))
      .filter(i => !q || `${i.title} ${i.author} ${i.status} ${i.type} ${i.location || ''} ${i.series || ''} ${i.borrower || ''} ${(i.tags||[]).join(' ')}`.toLowerCase().includes(q)),
    view.sort
  );
  const isFiltered = Boolean(q) || Boolean(activeStat);

  return (
    <Shell>
      <div className="pageView">
        <div className={`pageHeaderRow${booksSwitch ? ' hasSwitch' : ''}`}>
          <h2 className="pageTitle">{title}</h2>
          {booksSwitch && <AddBookLink />}
          {booksSwitch && <BooksSwitch />}
        </div>
        <p className="pageSubtitle">{subtitle}</p>

        {stats.length > 0 && (
          <div className="inventoryHero">
            {stats.map(stat => {
              const value = stat.value !== undefined ? stat.value : items.filter(stat.test || (() => true)).length;
              if (!stat.test && stat.id !== 'all') {
                return <div key={stat.id} className="inventoryStat"><div className="statLabel">{stat.label}</div><div className="statValue">{value}</div></div>;
              }
              const isActive = stat.id === 'all' ? !activeStat : view.filter === stat.id;
              return (
                <button key={stat.id} type="button" className={`inventoryStat${isActive ? ' isActive' : ''}`} aria-pressed={isActive} onClick={() => setView({ filter: isActive ? 'all' : stat.id })}>
                  <span className="statLabel">{stat.label}</span>
                  <span className="statValue">{value}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="listToolbar">
          <div className="searchBar">
            <input type="search" aria-label={`Search ${title}`} value={view.query} onChange={e => setView({ query: e.target.value })} placeholder="Search titles, authors, tags, locations" />
          </div>
          <SortSelect value={view.sort} onChange={sort => setView({ sort })} />
        </div>
        <p className="resultCount" aria-live="polite">
          {isFiltered ? `${filtered.length} of ${plural(items.length, noun)}` : plural(items.length, noun)}
          {isFiltered && <> · <button type="button" className="linkButton" onClick={() => setView({ query: '', filter: 'all' })}>Clear filters</button></>}
        </p>

        {filtered.length === 0 ? (
          <div className="emptyState">{items.length === 0 ? (emptyText || 'Nothing here yet.') : 'No books match this search.'}</div>
        ) : (
          <div className="detailList stacksList">{filtered.map(item => <BookCard key={item.id} item={item} />)}</div>
        )}
      </div>
    </Shell>
  );
}

function StacksPage() {
  const { stacks } = useLibrary();
  return (
    <InventoryPage
      title="The Stacks"
      subtitle="Physical holdings with locations, tags, and ownership details."
      items={stacks}
      booksSwitch
      emptyText="No physical books yet. Use Add a Book to shelve the first one."
      stats={[
        { id: 'all', label: 'Physical Volumes' },
        { id: 'loan', label: 'On Loan', test: b => b.status === 'On Loan' },
        { id: 'signed', label: 'Signed', test: b => (b.tags||[]).includes('Signed') },
      ]}
    />
  );
}

function ArchivesPage() {
  const { archives } = useLibrary();
  return (
    <InventoryPage
      title="The Archives"
      subtitle="Ebooks and audiobooks in the collection."
      items={archives}
      booksSwitch
      emptyText="No ebooks or audiobooks yet. Use Add a Book to file the first one."
      stats={[
        { id: 'all', label: 'Digital Volumes' },
        { id: 'audio', label: 'Audiobooks', test: b => b.type === 'Audiobook' },
        { id: 'ebook', label: 'Ebooks', test: b => b.type === 'Ebook' },
      ]}
    />
  );
}

function CirculationPage() {
  const { stacks } = useLibrary();
  const loaned = stacks.filter(b => b.status === 'On Loan');
  const uniqueBorrowers = new Set(loaned.map(b => b.borrower).filter(Boolean)).size;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const weekAhead = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);
  weekAhead.setHours(23, 59, 59, 999);
  const isDueThisWeek = (b) => {
    const due = toDate(b.dueAt);
    return Boolean(due) && due >= startOfToday && due <= weekAhead;
  };
  const isOverdue = (b) => {
    const due = toDate(b.dueAt);
    return Boolean(due) && due < startOfToday;
  };

  return (
    <InventoryPage
      title="The Circulation Desk"
      subtitle="Books currently out on loan."
      items={loaned}
      noun="loan"
      emptyText="No books are out on loan."
      stats={[
        { id: 'all', label: 'Out on Loan' },
        { id: 'week', label: 'Due This Week', test: isDueThisWeek },
        loaned.some(isOverdue)
          ? { id: 'overdue', label: 'Overdue', test: isOverdue }
          : { id: 'borrowers', label: 'Borrowers', value: uniqueBorrowers },
      ]}
    />
  );
}
function QueuePage() {
  const { queue, allBooks } = useLibrary();
  const [managing, setManaging] = React.useState(false);
  const [selected, setSelected] = React.useState(new Set());

  const toggleSelect = (id) => {
    if (!managing) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const selectAll = () => {
    if (selected.size === queue.length) setSelected(new Set());
    else setSelected(new Set(queue.map(q => q.id)));
  };

  const deleteSelected = async () => {
    const ok = await confirmDialog({
      title: `Delete ${plural(selected.size, 'book')}?`,
      message: 'This removes them from the whole library, not only from the queue. It cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    const batch = writeBatch(db);
    selected.forEach(id => {
      batch.delete(doc(db, 'books', id));
    });
    await batch.commit();
    setSelected(new Set());
    setManaging(false);
  };

  const moveSubQueueItem = async (subQueue, index, direction) => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === subQueue.length - 1) return;
    const newSubQueue = [...subQueue];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const temp = newSubQueue[index];
    newSubQueue[index] = newSubQueue[targetIndex];
    newSubQueue[targetIndex] = temp;
    const batch = writeBatch(db);
    newSubQueue.forEach((q, i) => {
      batch.update(doc(db, 'books', q.id), { queueOrder: i });
    });
    await batch.commit();
  };

  const physicalEbookQueue = queue.filter(b => b.type === 'Physical' || b.type === 'Ebook');
  const audiobookQueue = queue.filter(b => b.type === 'Audiobook');

  const renderQueueItem = (q, index, subQueue) => {
    const isSelected = selected.has(q.id);
    const meta = (
      <div className="detailMeta">
        <h4>{q.title}</h4>
        <div className="author">{q.author}</div>
        <div className="tags">
          {q.series && <span className="tag-series">{q.series}{q.seriesNumber ? ` #${q.seriesNumber}` : ''}</span>}
          {(q.tags||[]).map(t => <span key={t}>{t}</span>)}
        </div>
      </div>
    );
    if (managing) {
      return (
        <div
          key={q.id}
          className={`detailCard queueCard isSelectable${isSelected ? ' isSelected' : ''}`}
          {...pressable(() => toggleSelect(q.id))}
          aria-pressed={isSelected}
        >
          <input type="checkbox" checked={isSelected} readOnly tabIndex={-1} aria-hidden="true" />
          <div className="detailCover"><BookCover label={q.title} coverUrl={q.coverUrl} small /></div>
          {meta}
        </div>
      );
    }

    return (
      <div key={q.id} className="detailCard queueCard">
        <div className="queueOrder">
          <button type="button" className="iconButton" onClick={() => moveSubQueueItem(subQueue, index, 'up')} disabled={index === 0} aria-label={`Move ${q.title} up`}>
            <ChevronUpIcon />
          </button>
          <button type="button" className="iconButton" onClick={() => moveSubQueueItem(subQueue, index, 'down')} disabled={index === subQueue.length - 1} aria-label={`Move ${q.title} down`}>
            <ChevronDownIcon />
          </button>
        </div>
        <Link to={`/book/${q.id}`} state={{ from: '/queue' }} className="queueBook">
          <div className="detailCover"><BookCover label={q.title} coverUrl={q.coverUrl} small /></div>
          {meta}
        </Link>
        <button
          type="button"
          className="btn btnQuiet btnSmall"
          onClick={async () => {
            await updateDoc(doc(db, 'books', q.id), { status: 'Currently Reading', inQueue: false, startedAt: todayISO() });
            notify(`"${q.title}" is now on the desk.`, 'success');
          }}
        >
          Read now
        </button>
      </div>
    );
  };

  const renderGroup = (heading, list, emptyText) => (
    <>
      <h3 className="queueGroupTitle">{heading} <span className="queueGroupCount">{list.length}</span></h3>
      {list.length === 0 ? (
        <p className="pageSubtitle queueEmpty">{emptyText}</p>
      ) : (
        <div className="detailList queueList">
          {list.map((q, index) => renderQueueItem(q, index, list))}
        </div>
      )}
    </>
  );

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">The Reading Queue</h2>
        <p className="pageSubtitle">What to read next, in order.</p>

        <div className="narrowColumn">
          {queue.length === 0 ? (
            <div className="emptyState">
              <p>The queue is empty. Add a book and tick "Add to Reading Queue", or queue one from its page.</p>
              <Link to="/add-book" className="btn btnPrimary">Add a Book</Link>
            </div>
          ) : (
            <section className="ledgerPanel">
              <div className="queueToolbar">
                {managing ? (
                  <>
                    <span className="resultCount" aria-live="polite">{selected.size} selected</span>
                    <button type="button" onClick={selectAll} className="btn btnQuiet btnSmall">{selected.size === queue.length ? 'Deselect all' : 'Select all'}</button>
                    <button type="button" onClick={deleteSelected} disabled={selected.size === 0} className="btn btnDanger btnSmall">Delete</button>
                    <button type="button" onClick={() => { setManaging(false); setSelected(new Set()); }} className="btn btnQuiet btnSmall">Done</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setManaging(true)} className="btn btnQuiet btnSmall">Select books</button>
                )}
              </div>
              {renderGroup('Books and Ebooks', physicalEbookQueue, 'No books in this queue.')}
              {renderGroup('Audiobooks', audiobookQueue, 'No audiobooks in this queue.')}
            </section>
          )}
        </div>
      </div>
    </Shell>
  );
}

function AnnalsPage() {
  const { allBooks } = useLibrary();

  const annals = allBooks.filter(b => b.finishedAt).sort((a,b) => dateValue(b.finishedAt) - dateValue(a.finishedAt));
  const groupedAnnals = {};
  annals.forEach(b => {
    const year = yearOf(b.finishedAt);
    if (!groupedAnnals[year]) groupedAnnals[year] = [];
    groupedAnnals[year].push(b);
  });

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">The Reading Annals</h2>
        <p className="pageSubtitle">Every book you have finished, by year.</p>
        
        <div className="narrowColumn">
          <section className="ledgerPanel annalsPanel">
            <div className="timelineBlock">
              {annals.length === 0 ? (
                <p className="pageSubtitle">No finished books yet. Mark a book as finished and it will appear here.</p>
              ) : (
                Object.entries(groupedAnnals).sort((a,b)=>b[0]-a[0]).map(([year, books]) => (
                  <div key={year} style={{marginBottom: "16px"}}>
                    <div className="year annalsYear">{year} <span className="queueGroupCount">{plural(books.length, 'book')}</span></div>
                    {books.map(b => (
                      <Link to={`/book/${b.id}`} state={{ from: '/annals' }} key={b.id} className="entry entryLink annalsEntry">
                        <span><strong>{b.title}</strong>{b.author ? <span className="entryAuthor">, {b.author}</span> : null}</span>
                        <span className="entryDate">{formatDate(b.finishedAt, { month: 'short', day: 'numeric' })}</span>
                      </Link>
                    ))}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}
function DeparturesPage() {
  const { departures } = useLibrary();
  const sorted = sortBooks(departures, 'title');
  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">The Ledger of Departures</h2>
        <p className="pageSubtitle">Books that left the collection permanently.</p>
        {sorted.length === 0 ? (
          <div className="emptyState">No books have left the collection.</div>
        ) : (
          <div className="departuresGrid">
            {sorted.map(d => (
              <Link key={d.id} to={`/book/${d.id}`} state={{ from: '/departures' }} className="departureCard">
                <BookCover label={d.title} coverUrl={d.coverUrl} small muted />
                <div className="detailMeta">
                  <h4>{d.title}</h4>
                  <div className="author">{d.author}</div>
                  <div className="tags"><span>{d.status}</span></div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Shell>
  );
}
function CatalogPage() { 
  const { allBooks } = useLibrary(); 
  const [view, setView] = useListState('catalog', { query: '', typeFilter: 'All', statusFilter: 'All', ratingFilter: 'All', sort: 'title' });
  const { query, typeFilter, statusFilter, ratingFilter, sort } = view;
  const setQuery = (v) => setView({ query: v });
  const setTypeFilter = (v) => setView({ typeFilter: v });
  const setStatusFilter = (v) => setView({ statusFilter: v });
  const setRatingFilter = (v) => setView({ ratingFilter: v });
  const setSort = (v) => setView({ sort: v });

  const filtered = allBooks.filter(i => { 
    const matchesQuery = `${i.title} ${i.author} ${i.series || ''} ${i.location || ''} ${(i.tags||[]).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()); 
    const matchesType = typeFilter === 'All' || i.type === typeFilter; 
    const matchesStatus = statusFilter === 'All' || i.status === statusFilter || (statusFilter === 'Queue' && i.inQueue); 
    const matchesRating = ratingFilter === 'All' || 
                          (ratingFilter === '7' && i.rating === 7) ||
                          (ratingFilter === '6+' && i.rating >= 6) ||
                          (ratingFilter === '5+' && i.rating >= 5) ||
                          (ratingFilter === '4+' && i.rating >= 4) ||
                          (ratingFilter === 'Unrated' && (!i.rating || i.rating === 0));
    return matchesQuery && matchesType && matchesStatus && matchesRating; 
  }); 

  const sorted = sortBooks(filtered, sort);
  const isFiltered = filtered.length !== allBooks.length;
  return (
    <Shell>
      <div className="pageView">
        <div className="pageHeaderRow hasSwitch">
          <h2 className="pageTitle">The Catalog</h2>
          <AddBookLink />
          <BooksSwitch />
        </div>
        <p className="pageSubtitle">Every book on record, including the wishlist and departures.</p>
        <div className="listToolbar">
          <div className="searchBar">
            <input type="search" aria-label="Search the catalog" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search the full catalog" />
          </div>
          <select className="selectField" aria-label="Format" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}>
            <option value="All">All formats</option>
            <option value="Physical">Physical</option>
            <option value="Ebook">Ebook</option>
            <option value="Audiobook">Audiobook</option>
          </select>
          <select className="selectField" aria-label="Status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="All">All statuses</option>
            <option value="Owned">Owned</option>
            <option value="Queue">In queue</option>
            <option value="Wishlist">Wishlist</option>
            <option value="Currently Reading">Currently reading</option>
            <option value="On Loan">On loan</option>
            <option value="Borrowed">Borrowed</option>
            <option value="Sold">Sold</option>
            <option value="Donated">Donated</option>
            <option value="Gifted">Gifted</option>
          </select>
          <select className="selectField" aria-label="Rating" value={ratingFilter} onChange={e=>setRatingFilter(e.target.value)}>
            <option value="All">All ratings</option>
            <option value="7">7 of 7</option>
            <option value="6+">6 and up</option>
            <option value="5+">5 and up</option>
            <option value="4+">4 and up</option>
            <option value="Unrated">Unrated</option>
          </select>
          <SortSelect value={sort} onChange={setSort} />
        </div>
        <p className="resultCount" aria-live="polite">{isFiltered ? `${sorted.length} of ${plural(allBooks.length, 'book')}` : plural(allBooks.length, 'book')}</p>
        {sorted.length === 0 ? (
          <div className="emptyState">{allBooks.length === 0 ? 'The catalog is empty. Add your first book.' : 'No books match these filters.'}</div>
        ) : (
          <div className="detailList stacksList">{sorted.map(item => <BookCard key={item.id} item={item} />)}</div>
        )}
      </div>
    </Shell>
  );
}
function BookPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { allBooks } = useLibrary();
  const { id } = useParams();
  const found = allBooks.find(b => b.id === id);
  const item = found || { title: '', author: '', status: '', quotes: [] };
  const fromPath = location.state?.from || '';

  const [showExLibris, setShowExLibris] = React.useState(false);
  const [quoteText, setQuoteText] = React.useState('');
  const [quotePage, setQuotePage] = React.useState('');
  const [quoteNotes, setQuoteNotes] = React.useState('');

  const [sessionPage, setSessionPage] = React.useState('');
  const [sessionDate, setSessionDate] = React.useState(todayISO());
  const [sessionNotes, setSessionNotes] = React.useState('');

  React.useEffect(() => {
    if (found && found.currentPage !== undefined) setSessionPage(found.currentPage);
  }, [found?.id, found?.currentPage]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (!showExLibris) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowExLibris(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showExLibris]);

  const save = async (fields, message) => {
    try {
      await updateDoc(doc(db, 'books', item.id), fields);
      if (message) notify(message, 'success');
      return true;
    } catch (err) {
      console.error(err);
      notify('That change could not be saved. Check your connection and try again.', 'error');
      return false;
    }
  };

  const handleLogSession = async (e) => {
    e.preventDefault();
    if (!sessionPage.toString().trim() || !item.id) return;
    const pastSessions = Array.isArray(item.readingSessions) ? item.readingSessions : [];
    const newPage = parseInt(sessionPage, 10);
    const totalP = parseInt(item.totalPages, 10);
    if (isNaN(newPage) || newPage < 0) return notify('Enter a valid page number.', 'error');

    const updatedFields = {
      currentPage: newPage,
      readingSessions: [...pastSessions, { page: newPage, date: sessionDate, notes: sessionNotes.trim(), addedAt: todayISO() }],
    };

    let finished = false;
    if (!isNaN(totalP) && totalP > 0 && newPage >= totalP) {
      finished = await confirmDialog({ title: 'Mark as finished?', message: `You reached page ${newPage} of ${totalP}.`, confirmLabel: 'Mark finished', cancelLabel: 'Not yet' });
      if (finished) {
        updatedFields.status = 'Owned';
        updatedFields.inQueue = false;
        updatedFields.finishedAt = sessionDate;
      }
    }

    if (await save(updatedFields, finished ? 'Finished. Added to your Annals.' : 'Session logged.')) setSessionNotes('');
  };

  const handleStart = () => save({ status: 'Currently Reading', inQueue: false, startedAt: item.startedAt || todayISO() }, 'Now on the desk.');

  const handleFinish = () => save({ status: 'Owned', inQueue: false, finishedAt: todayISO() }, 'Finished. Added to your Annals.');

  const handleReturn = () => {
    const pastLoans = Array.isArray(item.loans) ? item.loans : [];
    const newLoan = {
      borrower: item.borrower || 'Unknown Borrower',
      lentAt: item.lentAt || todayISO(),
      returnedAt: todayISO()
    };
    return save({ status: 'Owned', borrower: '', lentAt: '', dueAt: '', loans: [...pastLoans, newLoan] }, 'Marked as returned.');
  };

  const handleAcquire = () => save({ status: 'Owned', price: '', purchaseUrl: '' }, 'Moved from the wishlist into your collection.');

  const handleDeleteBook = async () => {
    if (!item.id) return;
    const ok = await confirmDialog({ title: `Delete "${item.title}"?`, message: 'Its notes, passages and reading log go with it. This cannot be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await deleteDoc(doc(db, 'books', item.id));
      notify(`"${item.title}" was deleted.`);
      navigate(fromPath || '/', { replace: true });
    } catch (err) {
      console.error(err);
      notify('The book could not be deleted. Try again.', 'error');
    }
  };

  const handleAddQuote = async (e) => {
    e.preventDefault();
    if (!quoteText.trim()) return;
    const pastQuotes = Array.isArray(item.quotes) ? item.quotes : [];
    const newQuote = { text: quoteText.trim(), page: quotePage.trim(), notes: quoteNotes.trim(), addedAt: todayISO() };
    if (await save({ quotes: [...pastQuotes, newQuote] }, 'Passage recorded.')) {
      setQuoteText('');
      setQuotePage('');
      setQuoteNotes('');
    }
  };

  if (!found) {
    return (
      <Shell>
        <div className="pageView">
          <h2 className="pageTitle">Book Not Found</h2>
          <div className="emptyState">
            <p>This book is not in your library. It may have been deleted.</p>
            <Link to="/catalog" className="btn btnPrimary">Open the Catalog</Link>
          </div>
        </div>
      </Shell>
    );
  }

  let progressPct = 0;
  let hasProgress = false;
  const cur = parseInt(item.currentPage, 10);
  const tot = parseInt(item.totalPages, 10);
  if (!isNaN(cur) && !isNaN(tot) && tot > 0) {
    progressPct = Math.min(100, Math.max(0, Math.round((cur / tot) * 1000) / 10));
    hasProgress = true;
  }

  const sessions = Array.isArray(item.readingSessions) ? item.readingSessions : [];
  const quotes = Array.isArray(item.quotes) ? item.quotes : [];
  const pastLoans = Array.isArray(item.loans) ? item.loans : [];
  const isReading = item.status === 'Currently Reading';
  const canStart = ['Owned', 'Queue', 'Borrowed'].includes(item.status);
  const showLog = isReading || sessions.length > 0 || Boolean(item.reading) || Boolean(item.startedAt) || Boolean(item.finishedAt);
  const hasText = (v) => typeof v === 'string' && v.trim() !== '';
  const isPhysical = item.type === 'Physical';
  const facts = [
    { label: 'Format', value: item.type || 'Unrecorded' },
    isPhysical
      ? { label: 'Location', value: item.location || 'Unassigned' }
      : { label: 'Length', value: tot > 0 ? plural(tot, 'page') : 'Unrecorded' },
    { label: 'Cataloged', value: item.cataloged || (item.addedAt ? formatDate(item.addedAt, { month: 'short', year: 'numeric' }) : 'Unrecorded') },
  ];

  return (
    <Shell>
      <div className="pageView">
        <div className="bookHero">
          <BookCover label={item.title || 'Book'} coverUrl={item.coverUrl} />
          <div className="bookHeroText">
            <h2 className="pageTitle bookHeroTitle">{item.title}</h2>
            <p className="author bookHeroAuthor">{item.author}</p>
            {item.series && (
              <p className="bookHeroSeries">
                <Link to="/series">{item.series}</Link>{item.seriesNumber ? `, book ${item.seriesNumber}` : ''}
              </p>
            )}
            {item.rating > 0 && <div className="bookHeroRating"><Stars rating={item.rating} size={18} showValue /></div>}

            <div className="tags">
              <span className={item.status === 'On Loan' ? 'tag-loan' : item.status === 'Wishlist' ? 'tag-wishlist' : undefined}>
                {item.status === 'On Loan' && item.borrower ? `On loan to ${item.borrower}` : item.status}
              </span>
              {item.inQueue && item.status !== 'Queue' && <span>In queue</span>}
              {item.status === 'Wishlist' && item.price && <span className="tag-wishlist-detail">Price: {item.price}</span>}
              {(item.tags || []).map(t => <span key={t}>{t}</span>)}
              {item.status === 'Wishlist' && item.purchaseUrl && <a href={item.purchaseUrl} target="_blank" rel="noopener noreferrer" className="purchase-link">Where to buy</a>}
            </div>

            {hasProgress && isReading && (
              <div className="bookProgressBlock bookHeroProgress">
                <div className="progressLine">
                  <span>Page <strong>{item.currentPage}</strong> of <strong>{item.totalPages}</strong></span>
                  <strong style={{ color: 'var(--blue)' }}>{progressPct}%</strong>
                </div>
                <div className="progressBarBg" style={{ height: '8px', borderRadius: '4px', overflow: 'hidden' }} role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPct)}>
                  <div className="progressBarFill" style={{ width: `${progressPct}%`, height: '100%', transition: 'width 0.4s ease' }} />
                </div>
              </div>
            )}

            <dl className="bookMetaGrid">
              {facts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
            </dl>

            <div className="bookActions">
              {isReading && <button type="button" onClick={handleFinish} className="btn btnPrimary">Mark finished</button>}
              {item.status === 'On Loan' && <button type="button" onClick={handleReturn} className="btn btnPrimary">Mark returned</button>}
              {item.status === 'Wishlist' && <button type="button" onClick={handleAcquire} className="btn btnPrimary">Mark as acquired</button>}
              {canStart && <button type="button" onClick={handleStart} className="btn btnPrimary">{item.finishedAt ? 'Read again' : 'Start reading'}</button>}
              <Link to={`/edit-book/${item.id}`} className="btn btnQuiet">Edit</Link>
              {item.finishedAt && <button type="button" onClick={() => setShowExLibris(true)} className="btn btnQuiet">Ex Libris card</button>}
              <button type="button" onClick={handleDeleteBook} className="btn btnDangerQuiet">Delete</button>
            </div>
          </div>
        </div>

        {showExLibris && (
        <div role="dialog" aria-modal="true" aria-label={`Ex Libris card for ${item.title}`} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }} onClick={() => setShowExLibris(false)}>
          <div style={{ background: '#fcf8f2', border: '8px double #c7b8a4', maxWidth: '380px', width: '100%', padding: '30px 24px', position: 'relative', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', borderRadius: '4px', fontFamily: 'var(--font-display)', color: '#3c3228', backgroundImage: 'radial-gradient(rgba(0,0,0,0.02) 20%, transparent 20%), radial-gradient(rgba(0,0,0,0.02) 20%, transparent 20%)', backgroundSize: '8px 8px', backgroundPosition: '0 0, 4px 4px' }} onClick={e => e.stopPropagation()}>
            <button style={{ position: 'absolute', top: '10px', right: '14px', background: 'transparent', border: 'none', fontSize: '24px', cursor: 'pointer', color: '#71645a', fontFamily: 'inherit' }} aria-label="Close card" autoFocus onClick={() => setShowExLibris(false)}>×</button>
            <div style={{ border: '1px solid #c7b8a4', padding: '16px', background: 'rgba(255,255,255,0.7)', borderRadius: '2px', textAlign: 'center' }}>
              <div style={{ fontSize: '13px', letterSpacing: '4px', color: '#b79f7b', textTransform: 'uppercase', marginBottom: '8px', borderBottom: '1px solid var(--line)', paddingBottom: '6px' }}>Ex Libris</div>
              <h3 style={{ fontSize: '32px', margin: '10px 0 2px 0', lineHeight: 1.1 }}>{item.title}</h3>
              <div style={{ fontSize: '16px', color: '#71645a', fontStyle: 'italic', marginBottom: '14px' }}>{item.author}</div>
              {item.rating > 0 && <div role="img" aria-label={`Rated ${item.rating} out of 7`} style={{ color: '#dca842', fontSize: '20px', margin: '10px 0' }}>{'★'.repeat(item.rating)}</div>}
              <div style={{ display: 'inline-block', border: '2px solid #a05252', color: '#a05252', textTransform: 'uppercase', padding: '4px 10px', fontSize: '13px', fontWeight: 'bold', letterSpacing: '2px', borderRadius: '4px', margin: '14px 0', transform: 'rotate(-4deg)', boxShadow: '0 0 0 1px #a05252' }}>
                COMPLETED &middot; {item.finishedAt ? formatDate(item.finishedAt, { month: 'short', day: 'numeric', year: 'numeric'}) : 'TODAY'}
              </div>
              <div style={{ borderTop: '1px dashed var(--line)', marginTop: '14px', paddingTop: '12px', fontSize: '13px', fontStyle: 'italic', color: '#71645a', lineHeight: 1.4, textAlign: 'left' }}>
                "{item.reading || item.provenance || 'A treasured addition to the collection.'}"
              </div>
              <div style={{ marginTop: '20px', fontSize: '13px', letterSpacing: '1px', textTransform: 'uppercase', color: '#b79f7b' }}>Benedict Library Ledger</div>
            </div>
          </div>
        </div>
      )}

        {(item.status === 'On Loan' || pastLoans.length > 0) && (
          <section className="panel bookSection">
            <h3>Lending Registry</h3>
            {item.status === 'On Loan' && (
              <div className="loanStatusBox">
                <div>Currently lent to <strong>{item.borrower || 'an unrecorded borrower'}</strong></div>
                <div className="loanDates">
                  <span>Lent {item.lentAt ? formatDate(item.lentAt) : 'on an unrecorded date'}</span>
                  <span>{item.dueAt ? `Due ${formatDate(item.dueAt)}` : 'No due date'}</span>
                </div>
              </div>
            )}
            {pastLoans.length > 0 && (
              <>
                <h4 className="bookSubheading">Past loans</h4>
                <ul className="plainList">
                  {pastLoans.map((loan, idx) => (
                    <li key={idx} className="ruleItem">
                      Lent to <strong>{loan.borrower}</strong>, {loan.lentAt ? formatDate(loan.lentAt) : 'unrecorded'} to {loan.returnedAt ? formatDate(loan.returnedAt) : 'unrecorded'}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {showLog && (
          <section className="panel bookSection">
            <h3>Reading Log</h3>
            {(item.startedAt || item.finishedAt) && (
              <p className="bookSectionMeta">
                {item.startedAt && <span>Started {formatDate(item.startedAt)}</span>}
                {item.finishedAt && <span>Finished {formatDate(item.finishedAt)}</span>}
              </p>
            )}

            {sessions.length > 0 ? (
              <div className="sessionList">
                {[...sessions].sort((a,b) => dateValue(b.date) - dateValue(a.date)).map((s, idx) => (
                  <div key={idx} className="sessionCard">
                    <div className="sessionHead">
                      <span>Page {s.page}</span>
                      <span>{s.date ? formatDate(s.date) : 'Unrecorded'}</span>
                    </div>
                    {s.notes && <p>{s.notes}</p>}
                  </div>
                ))}
              </div>
            ) : (
              item.reading && <p className="sessionCard sessionNote">{item.reading}</p>
            )}

            {isReading && (
              <form onSubmit={handleLogSession} className="inlineForm">
                <h4 className="bookSubheading">Log a reading session</h4>
                <div className="form-grid-2col">
                  <div className="field">
                    <label className="fieldLabel" htmlFor="session-page">Page reached</label>
                    <input id="session-page" className="textInput" type="number" inputMode="numeric" value={sessionPage} onChange={e => setSessionPage(e.target.value)} required min="0" />
                  </div>
                  <div className="field">
                    <label className="fieldLabel" htmlFor="session-date">Date</label>
                    <input id="session-date" className="textInput" type="date" value={sessionDate} max={todayISO()} onChange={e => setSessionDate(e.target.value)} required />
                  </div>
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="session-notes">Reflections <span className="fieldOptional">optional</span></label>
                  <textarea id="session-notes" className="textInput" value={sessionNotes} onChange={e => setSessionNotes(e.target.value)} />
                </div>
                <div className="formRowEnd">
                  <button type="submit" className="btn btnPrimary">Log session</button>
                </div>
              </form>
            )}
          </section>
        )}

        <section className="panel bookSection">
          <h3>Commonplace Book</h3>
          {quotes.length > 0 && (
            <div className="sessionList">
              {quotes.map((q, idx) => (
                <blockquote key={idx} className="quoteCard">
                  <p>{q.text}</p>
                  <footer>
                    <span>{q.page ? `Page ${q.page}` : 'Page unrecorded'}</span>
                    {q.notes && <span className="quoteTheme">{q.notes}</span>}
                  </footer>
                </blockquote>
              ))}
            </div>
          )}
          <details className="formDetails inlineDetails" open={quotes.length === 0 ? undefined : false}>
            <summary>Record a passage</summary>
            <form onSubmit={handleAddQuote} className="inlineForm">
              <div className="field">
                <label className="fieldLabel" htmlFor="quote-text">Passage</label>
                <textarea id="quote-text" className="textInput" value={quoteText} onChange={e => setQuoteText(e.target.value)} required />
              </div>
              <div className="form-grid-price-url">
                <div className="field">
                  <label className="fieldLabel" htmlFor="quote-page">Page <span className="fieldOptional">optional</span></label>
                  <input id="quote-page" className="textInput" type="text" inputMode="numeric" value={quotePage} onChange={e => setQuotePage(e.target.value)} />
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="quote-notes">Note or theme <span className="fieldOptional">optional</span></label>
                  <input id="quote-notes" className="textInput" type="text" value={quoteNotes} onChange={e => setQuoteNotes(e.target.value)} />
                </div>
              </div>
              <div className="formRowEnd">
                <button type="submit" className="btn btnPrimary">Record passage</button>
              </div>
            </form>
          </details>
        </section>

        {(hasText(item.provenance) || hasText(item.ownership)) && (
          <div className="bookFacts">
            {hasText(item.provenance) && (
              <section className="bookDetailSection">
                <h3>Provenance and Notes</h3>
                <p>{item.provenance}</p>
              </section>
            )}
            {hasText(item.ownership) && (
              <section className="bookDetailSection">
                <h3>Ownership</h3>
                <p>{item.ownership}</p>
              </section>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}

function SeriesPage() {
  const { allBooks } = useLibrary();

  const seriesGroups = allBooks.reduce((acc, b) => {
    if (b.series) {
      acc[b.series] = acc[b.series] || [];
      acc[b.series].push(b);
    }
    return acc;
  }, {});

  const [query, setQuery] = React.useState('');
  const [expandedSeries, setExpandedSeries] = React.useState(null);
  const allNames = Object.keys(seriesGroups);
  const seriesNames = allNames.filter(s => s.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => a.localeCompare(b));

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">The Series</h2>
        <p className="pageSubtitle">Books grouped by the series they belong to.</p>
        {allNames.length > 0 && (
          <div className="listToolbar">
            <div className="searchBar"><input type="search" aria-label="Search series" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search series" /></div>
          </div>
        )}

        {seriesNames.length === 0 ? (
          <div className="emptyState">{allNames.length === 0 ? 'No series yet. Give a book a series name on its edit page and it will appear here.' : 'No series match this search.'}</div>
        ) : (
          <div className="seriesList">
            {seriesNames.map((s, i) => {
              const isExpanded = expandedSeries === s;
              const books = [...seriesGroups[s]].sort((a, b) => {
                const numA = parseFloat(a.seriesNumber);
                const numB = parseFloat(b.seriesNumber);
                if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
                return (a.title || '').localeCompare(b.title || '');
              });
              const finished = books.filter(b => b.finishedAt).length;
              return (
                <div key={s}>
                  <button type="button" className={`seriesRow${isExpanded ? ' isOpen' : ''}`} aria-expanded={isExpanded} aria-controls={`series-${i}`} onClick={() => setExpandedSeries(isExpanded ? null : s)}>
                    <span className="seriesName">{s}</span>
                    <span className="seriesMeta">{plural(books.length, 'book')}{finished > 0 ? `, ${finished} read` : ''}</span>
                    <ChevronDownIcon />
                  </button>
                  {isExpanded && (
                    <div id={`series-${i}`} className="detailList seriesBooks">
                      {books.map(item => <BookCard key={item.id} item={item} />)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Shell>
  );
}

function InsightsPage() {
  const { allBooks } = useLibrary();

  // 1. Basic Stats
  const totalBooks = allBooks.length;

  // 2. Format Composition
  const formatTally = allBooks.reduce((acc, b) => {
    const type = b.type || 'Physical';
    acc[type] = (acc[type] || 0) + 1;
    return acc;
  }, { Physical: 0, Ebook: 0, Audiobook: 0 });

  // 3. Shelf Occupancy (active physical books, excluding departed)
  const activePhysical = allBooks.filter(b => b.type === 'Physical' && !['Gifted', 'Sold', 'Donated'].includes(b.status));
  const shelfOccupancy = activePhysical.reduce((acc, b) => {
    const loc = b.location || 'Unassigned';
    acc[loc] = (acc[loc] || 0) + 1;
    return acc;
  }, {});

  // 4. Top Collected Authors (split by physical/ebook and audiobook)
  const physicalEbookAuthorTally = allBooks.reduce((acc, b) => {
    const type = b.type || 'Physical';
    if (type === 'Physical' || type === 'Ebook') {
      const author = b.author || 'Unknown Author';
      acc[author] = (acc[author] || 0) + 1;
    }
    return acc;
  }, {});
  const sortedPhysicalEbookAuthors = Object.entries(physicalEbookAuthorTally).sort((a, b) => b[1] - a[1]).slice(0, 10);

  const audiobookAuthorTally = allBooks.reduce((acc, b) => {
    const type = b.type || 'Physical';
    if (type === 'Audiobook') {
      const author = b.author || 'Unknown Author';
      acc[author] = (acc[author] || 0) + 1;
    }
    return acc;
  }, {});
  const sortedAudiobookAuthors = Object.entries(audiobookAuthorTally).sort((a, b) => b[1] - a[1]).slice(0, 10);

  // 5. Annual Reading Velocity (with format breakdowns)
  const annualCompletions = allBooks.reduce((acc, b) => {
    if (b.finishedAt) {
      const year = yearOf(b.finishedAt);
      if (!isNaN(year)) {
        acc[year] = acc[year] || { total: 0, Physical: 0, Ebook: 0, Audiobook: 0 };
        const type = b.type === 'Physical' ? 'Physical' : (b.type === 'Ebook' ? 'Ebook' : 'Audiobook');
        acc[year].total += 1;
        acc[year][type] += 1;
      }
    }
    return acc;
  }, {});
  const sortedYears = Object.entries(annualCompletions).sort((a, b) => Number(a[0]) - Number(b[0]));
  const maxYearCount = Math.max(...Object.values(annualCompletions).map(y => y.total), 1);
  const maxFormatCount = Math.max(...Object.values(annualCompletions).flatMap(y => [y.Physical, y.Ebook, y.Audiobook]), 1);

  // 6. In Reading Queue Tally
  const queueBooksCount = allBooks.filter(b => b.status === 'Queue' || b.inQueue).length;

  // 7. Series Stats
  const seriesGroups = allBooks.reduce((acc, b) => {
    if (b.series) acc[b.series] = (acc[b.series] || 0) + 1;
    return acc;
  }, {});
  const totalSeries = Object.keys(seriesGroups).length;

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">Library Insights</h2>
        <p className="pageSubtitle">The collection in numbers.</p>

        {/* Overview Row */}
        <div className="inventoryHero" style={{ marginBottom: '24px' }}>
          <div className="inventoryStat">
            <div className="statLabel">Books on Record</div>
            <div className="statValue">{totalBooks}</div>
          </div>
          <div className="inventoryStat">
            <div className="statLabel">In Reading Queue</div>
            <div className="statValue">{queueBooksCount}</div>
          </div>
          <div className="inventoryStat">
            <div className="statLabel">Series</div>
            <div className="statValue">{totalSeries}</div>
          </div>
        </div>

        {/* Layout Grid */}
        <div className="insightsGrid">
          
          {/* Format Composition */}
          <section className="ledgerPanel" style={{ minHeight: 'auto' }}>
            <div className="panelTop">
              <h3>Formats</h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '14px' }}>
              {Object.entries(formatTally).map(([format, count]) => {
                const percentage = totalBooks > 0 ? Math.round((count / totalBooks) * 100) : 0;
                return (
                  <div key={format} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <strong>{format}</strong>
                      <span style={{ color: 'var(--muted)' }}>{plural(count, 'book')} ({percentage}%)</span>
                    </div>
                    <div className="progressContainer" style={{ height: '8px', border: 'none' }}>
                      <div className="progressFill" style={{ width: `${percentage}%`, background: 'var(--blue)', transition: 'width 0.3s ease' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Reading Velocity Bar Chart */}
          <section className="ledgerPanel" style={{ minHeight: 'auto' }}>
            <div className="panelTop">
              <h3>Books Finished by Year</h3>
            </div>
            {sortedYears.length === 0 ? (
              <p className="pageSubtitle" style={{ margin: '20px 0 0' }}>No finished books yet.</p>
            ) : (
              <div>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', height: '140px', marginTop: '24px', paddingBottom: '20px', borderBottom: '1px solid var(--line)' }}>
                  {sortedYears.map(([year, data]) => {
                    return (
                      <div key={year} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', width: '65px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 'bold', marginBottom: '6px' }}>{data.total}</span>
                        {/* Side-by-Side Grouped Bars */}
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'flex-end', height: '80px', width: '100%', justifyContent: 'center' }}>
                          {/* Physical Bar Group */}
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                            {data.Physical > 0 && <span style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '2px' }}>{data.Physical}</span>}
                            <div style={{ width: '10px', height: `${(data.Physical / maxFormatCount) * 100}%`, background: 'var(--blue)', borderRadius: '2px 2px 0 0', minHeight: data.Physical > 0 ? '2px' : '0' }} title={`${data.Physical} physical finished`} />
                          </div>
                          {/* Ebook Bar Group */}
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                            {data.Ebook > 0 && <span style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '2px' }}>{data.Ebook}</span>}
                            <div style={{ width: '10px', height: `${(data.Ebook / maxFormatCount) * 100}%`, background: 'var(--chart-ebook)', borderRadius: '2px 2px 0 0', minHeight: data.Ebook > 0 ? '2px' : '0' }} title={`${data.Ebook} ebook finished`} />
                          </div>
                          {/* Audiobook Bar Group */}
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
                            {data.Audiobook > 0 && <span style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '2px' }}>{data.Audiobook}</span>}
                            <div style={{ width: '10px', height: `${(data.Audiobook / maxFormatCount) * 100}%`, background: 'var(--chart-audio)', borderRadius: '2px 2px 0 0', minHeight: data.Audiobook > 0 ? '2px' : '0' }} title={`${data.Audiobook} audiobook finished`} />
                          </div>
                        </div>
                        <span style={{ fontSize: '13px', color: 'var(--muted)', marginTop: '8px', whiteSpace: 'nowrap' }}>{year}</span>
                      </div>
                    );
                  })}
                </div>
                {/* Visual Legend */}
                <div style={{ display: 'flex', justifyContent: 'center', gap: '14px', marginTop: '14px', fontSize: '13px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <div style={{ width: '12px', height: '12px', background: 'var(--blue)', borderRadius: '3px' }} />
                    <span>Physical</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <div style={{ width: '12px', height: '12px', background: 'var(--chart-ebook)', borderRadius: '3px' }} />
                    <span>Ebook</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <div style={{ width: '12px', height: '12px', background: 'var(--chart-audio)', borderRadius: '3px' }} />
                    <span>Audiobook</span>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Shelf Occupancy */}
          <section className="ledgerPanel" style={{ minHeight: 'auto' }}>
            <div className="panelTop">
              <h3>Books by Location</h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '14px' }}>
              {Object.entries(shelfOccupancy).length === 0 ? (
                <p className="pageSubtitle" style={{ margin: 0 }}>No physical books yet.</p>
              ) : (
                Object.entries(shelfOccupancy).sort((a,b) => b[1] - a[1]).map(([shelf, count]) => (
                  <div key={shelf} className="leaderRow">
                    <span className="leaderName" title={shelf}>{shelf}</span>
                    <span className="leaderDots" aria-hidden="true" />
                    <strong>{plural(count, 'book')}</strong>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Top Collected Authors */}
          <section className="ledgerPanel" style={{ minHeight: 'auto' }}>
            <div className="panelTop">
              <h3>Most Collected Authors</h3>
            </div>
            
            <div className="authorColumns">
              <div>
                <h4 style={{ borderBottom: '1px dashed var(--line)', paddingBottom: '4px', marginTop: 0, fontFamily: 'var(--font-display)', fontSize: '18px', color: 'var(--title)' }}>Books and ebooks</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                  {sortedPhysicalEbookAuthors.length === 0 ? (
                    <p className="pageSubtitle" style={{ margin: 0, fontSize: '13px' }}>None yet.</p>
                  ) : (
                    sortedPhysicalEbookAuthors.map(([author, count]) => (
                      <div key={author} className="leaderRow">
                        <span className="leaderName" title={author}>{author}</span>
                        <span className="leaderDots" aria-hidden="true" />
                        <strong>{count}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h4 style={{ borderBottom: '1px dashed var(--line)', paddingBottom: '4px', marginTop: 0, fontFamily: 'var(--font-display)', fontSize: '18px', color: 'var(--title)' }}>Audiobooks</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                  {sortedAudiobookAuthors.length === 0 ? (
                    <p className="pageSubtitle" style={{ margin: 0, fontSize: '13px' }}>None yet.</p>
                  ) : (
                    sortedAudiobookAuthors.map(([author, count]) => (
                      <div key={author} className="leaderRow">
                        <span className="leaderName" title={author}>{author}</span>
                        <span className="leaderDots" aria-hidden="true" />
                        <strong>{count}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>

        </div>
      </div>
    </Shell>
  );
}

function CommonplacePage() {
  const { allBooks } = useLibrary();

  // Aggregate all quotes from all books
  const allQuotes = allBooks.flatMap(b => {
    const quotes = Array.isArray(b.quotes) ? b.quotes : [];
    return quotes.map(q => ({ ...q, bookId: b.id, bookTitle: b.title, bookAuthor: b.author }));
  }).sort((a, b) => dateValue(b.addedAt) - dateValue(a.addedAt));

  const [query, setQuery] = React.useState('');
  const q = query.trim().toLowerCase();
  const shown = allQuotes.filter(item => !q || `${item.text} ${item.notes || ''} ${item.bookTitle} ${item.bookAuthor}`.toLowerCase().includes(q));

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">The Commonplace Book</h2>
        <p className="pageSubtitle">Passages you have recorded from your books.</p>
        {allQuotes.length === 0 ? (
          <div className="emptyState">No passages yet. Open any book and use "Record a passage".</div>
        ) : (
          <>
            <div className="listToolbar">
              <div className="searchBar"><input type="search" aria-label="Search passages" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search passages, themes, books" /></div>
            </div>
            <p className="resultCount" aria-live="polite">{q ? `${shown.length} of ${plural(allQuotes.length, 'passage')}` : plural(allQuotes.length, 'passage')}</p>
            {shown.length === 0 ? <div className="emptyState">No passages match this search.</div> : (
              <div className="quoteGrid">
                {shown.map((item, idx) => (
                  <blockquote key={idx} className="panel quotePanel">
                    <p>{item.text}</p>
                    <footer>
                      <span>
                        <Link to={`/book/${item.bookId}`} state={{ from: '/commonplace' }}>{item.bookTitle}</Link>
                        {item.bookAuthor ? `, ${item.bookAuthor}` : ''}{item.page ? `, p. ${item.page}` : ''}
                      </span>
                      {item.notes && <span className="quoteTheme">{item.notes}</span>}
                    </footer>
                  </blockquote>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}

function WishlistPage() {
  const { allBooks } = useLibrary();
  const wishlistBooks = sortBooks(allBooks.filter(b => b.status === 'Wishlist'), 'title');

  const handleAcquireBook = async (item) => {
    try {
      await updateDoc(doc(db, 'books', item.id), { status: 'Owned', price: '', purchaseUrl: '' });
      notify(`"${item.title}" moved into your collection.`, 'success');
    } catch (err) {
      console.error(err);
      notify('That change could not be saved. Try again.', 'error');
    }
  };

  return (
    <Shell>
      <div className="pageView">
        <div className="pageHeaderRow">
          <h2 className="pageTitle">The Wishlist</h2>
          <AddBookLink />
        </div>
        <p className="pageSubtitle">Books you would like to acquire.</p>
        {wishlistBooks.length === 0 ? (
          <div className="emptyState">The wishlist is empty. Add a book and set its status to Wishlist.</div>
        ) : (
          <>
            <p className="resultCount">{plural(wishlistBooks.length, 'book')}</p>
            <div className="detailList stacksList">
              {wishlistBooks.map(item => (
                <div key={item.id} className="detailCard queueCard">
                  <Link to={`/book/${item.id}`} state={{ from: '/wishlist' }} className="queueBook">
                    <div className="detailCover"><BookCover label={item.title} coverUrl={item.coverUrl} small /></div>
                    <div className="detailMeta">
                      <h4>{item.title}</h4>
                      <div className="author">{item.author}</div>
                      {item.price && <div className="tags"><span className="tag-wishlist-detail">{item.price}</span></div>}
                    </div>
                  </Link>
                  <div className="cardActions">
                    {item.purchaseUrl && <a href={item.purchaseUrl} target="_blank" rel="noopener noreferrer" className="btn btnQuiet btnSmall">Where to buy</a>}
                    <button type="button" onClick={() => handleAcquireBook(item)} className="btn btnPrimary btnSmall">Mark as acquired</button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

function Login() {
  const [isRegister, setIsRegister] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (isRegister && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (isRegister) {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      let friendlyMessage = err.message;
      if (err.code === 'auth/weak-password') {
        friendlyMessage = 'Password should be at least 6 characters.';
      } else if (err.code === 'auth/email-already-in-use') {
        friendlyMessage = 'This email is already registered.';
      } else if (err.code === 'auth/invalid-email') {
        friendlyMessage = 'Invalid email address.';
      } else if (['auth/user-not-found', 'auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(err.code)) {
        friendlyMessage = 'Incorrect email or password.';
      } else if (err.code === 'auth/too-many-requests') {
        friendlyMessage = 'Too many attempts. Wait a few minutes and try again.';
      } else if (err.code === 'auth/network-request-failed') {
        friendlyMessage = 'No connection. Check your network and try again.';
      }
      setError(friendlyMessage);
      setBusy(false);
    }
  };

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle" style={{ textAlign: 'center' }}>
          {isRegister ? 'Create an Account' : 'Librarian Access'}
        </h2>
        <div className="panel loginPanel">
          <form onSubmit={handleSubmit} className="loginForm">
            {error && <p className="formError" role="alert">{error}</p>}
            <div className="field">
              <label className="fieldLabel" htmlFor="login-email">Email address</label>
              <input id="login-email" className="textInput" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label className="fieldLabel" htmlFor="login-password">Password</label>
              <input id="login-password" className="textInput" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={isRegister ? 6 : undefined} />
              {isRegister && <span className="fieldHint">At least 6 characters.</span>}
            </div>
            {isRegister && (
              <div className="field">
                <label className="fieldLabel" htmlFor="login-confirm">Confirm password</label>
                <input id="login-confirm" className="textInput" type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required />
              </div>
            )}
            <button type="submit" className="btn btnPrimary" disabled={busy}>
              {busy ? 'One moment' : isRegister ? 'Create account' : 'Log in'}
            </button>
          </form>
          <div className="loginSwitch">
            <span>{isRegister ? 'Already have an account? ' : 'First time here? '}</span>
            <button
              type="button"
              className="linkButton"
              onClick={() => {
                setIsRegister(!isRegister);
                setError('');
                setPassword('');
                setConfirmPassword('');
              }}
            >
              {isRegister ? 'Log in' : 'Create an account'}
            </button>
          </div>
        </div>
      </div>
    </Shell>
  );
}

function NotFoundPage() {
  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">Page Not Found</h2>
        <div className="emptyState">
          <p>There is nothing shelved at this address.</p>
          <Link to="/" className="btn btnPrimary">Return home</Link>
        </div>
      </div>
    </Shell>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  React.useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() { 
  const [user, setUser] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [books, setBooks] = React.useState([]);
  const [booksLoading, setBooksLoading] = React.useState(true);

  const [challengeGoal, setChallengeGoal] = React.useState(20);
  const [challengeGoalLoading, setChallengeGoalLoading] = React.useState(true);

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setLoading(false);
      if (currentUser) {
        try {
          const email = currentUser.email.toLowerCase();
          await setDoc(doc(db, 'users', currentUser.uid), { email }, { merge: true });
          // Email -> uid lookup so friends can find this account by exact address (it cannot be listed).
          await setDoc(doc(db, 'userDirectory', email), { uid: currentUser.uid });
        } catch (e) {
          console.error("Error updating user email document:", e);
        }
      }
    });
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, 'users', user.uid, 'settings', 'challenge'), (docSnap) => {
      if (docSnap.exists()) {
        setChallengeGoal(docSnap.data().goal || 20);
      } else {
        setChallengeGoal(20);
      }
      setChallengeGoalLoading(false);
    }, (err) => {
      console.error("Error fetching challenge details:", err);
      setChallengeGoalLoading(false);
    });
    return unsub;
  }, [user]);

  React.useEffect(() => {
    if (!user) { setBooks([]); setBooksLoading(true); return; }
    const q = query(collection(db, 'books'), where('userId', '==', user.uid));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setBooks(data);
      setBooksLoading(false);
    }, (err) => {
      console.error("Error loading books:", err);
      setBooksLoading(false);
      notify('Your books could not be loaded. Check your connection and reload.', 'error');
    });
    return unsubscribe;
  }, [user]);

  if (loading || (user && booksLoading)) {
    return (
      <div className="page loadingScreen" role="status">
        <div className="loadingTitle">Benedict Library</div>
        <div className="loadingText">Opening the library</div>
      </div>
    );
  }

  if (!user) {
    return <BrowserRouter><UIHost /><Login /></BrowserRouter>;
  }

  const stacks = books.filter(b => b.type === 'Physical' && ['Owned', 'On Loan', 'Currently Reading', 'Borrowed'].includes(b.status));
  const archives = books.filter(b => (b.type === 'Ebook' || b.type === 'Audiobook') && ['Owned', 'On Loan', 'Currently Reading', 'Borrowed'].includes(b.status));
  const departures = books.filter(b => ['Gifted', 'Sold', 'Donated'].includes(b.status));
  const queue = books.filter(b => b.status === 'Queue' || b.inQueue).sort((a, b) => {
    if (a.queueOrder !== undefined && b.queueOrder !== undefined) return a.queueOrder - b.queueOrder;
    if (a.queueOrder !== undefined) return -1;
    if (b.queueOrder !== undefined) return 1;
    return (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0);
  });
  const recent = [...books].sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)).slice(0, 5);
  
  const libraryData = { stacks, archives, departures, queue, recent, allBooks: books, challengeGoal, challengeGoalLoading };

  return (
    <BookContext.Provider value={libraryData}>
      <BrowserRouter>
        <UIHost />
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/stacks" element={<StacksPage />} />
          <Route path="/archives" element={<ArchivesPage />} />
          <Route path="/circulation" element={<CirculationPage />} />
          <Route path="/queue" element={<QueuePage />} />
          <Route path="/annals" element={<AnnalsPage />} />
          <Route path="/departures" element={<DeparturesPage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/book/:id" element={<BookPage />} />
          <Route path="/add-book" element={<BookForm />} />
          <Route path="/edit-book/:id" element={<BookForm />} />
          <Route path="/series" element={<SeriesPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/commonplace" element={<CommonplacePage />} />
          <Route path="/wishlist" element={<WishlistPage />} />
          <Route path="/challenge" element={<ChallengePage />} />
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/friends/:friendId" element={<FriendProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </BookContext.Provider>
  ); 
}

function ChallengePage() {
  const { allBooks, challengeGoal } = useLibrary();
  const [editing, setEditing] = React.useState(false);
  const [newGoal, setNewGoal] = React.useState(challengeGoal);

  React.useEffect(() => {
    setNewGoal(challengeGoal);
  }, [challengeGoal]);

  const currentYear = new Date().getFullYear();

  // Books finished in the current calendar year
  const completedThisYear = allBooks.filter(b => {
    if (!b.finishedAt) return false;
    const finishYear = yearOf(b.finishedAt);
    return finishYear === currentYear;
  }).sort((a, b) => dateValue(b.finishedAt) - dateValue(a.finishedAt));

  // Sum total pages of completed books
  const totalPagesRead = completedThisYear.reduce((sum, b) => {
    const pages = parseInt(b.totalPages, 10);
    return isNaN(pages) ? sum : sum + pages;
  }, 0);

  const completedCount = completedThisYear.length;
  const pct = challengeGoal > 0 ? Math.min(100, Math.round((completedCount / challengeGoal) * 100)) : 0;

  const handleSaveGoal = async (e) => {
    e.preventDefault();
    const parsed = parseInt(newGoal, 10);
    if (isNaN(parsed) || parsed <= 0) return notify('Enter a goal of at least 1 book.', 'error');
    try {
      await setDoc(doc(db, 'users', auth.currentUser.uid, 'settings', 'challenge'), { goal: parsed, year: currentYear }, { merge: true });
      setEditing(false);
      notify(`Goal set to ${plural(parsed, 'book')} for ${currentYear}.`, 'success');
    } catch (err) {
      console.error(err);
      notify('The goal could not be saved. Try again.', 'error');
    }
  };

  // SVG circular ring properties
  const radius = 64;
  const stroke = 8;
  const normalizedRadius = radius - stroke;
  const circumference = normalizedRadius * 2 * Math.PI;
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  return (
    <Shell>
      <div className="pageView">
        
        <h2 className="pageTitle">The Reading Challenge</h2>
        <p className="pageSubtitle">Your goal for {currentYear}, and the books that count toward it.</p>

        <div className="challengeGrid">
          
          {/* Progress Overview Panel */}
          <section className="ledgerPanel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '30px 20px', minHeight: 'auto' }}>
            <div style={{ position: 'relative', width: `${radius * 2}px`, height: `${radius * 2}px` }}>
              <svg height={radius * 2} width={radius * 2} style={{ transform: 'rotate(-90deg)', overflow: 'visible' }} role="img" aria-label={`${pct}% of the goal complete`}>
                <circle
                  stroke="var(--line)"
                  fill="transparent"
                  strokeWidth={stroke}
                  r={normalizedRadius}
                  cx={radius}
                  cy={radius}
                />
                <circle
                  stroke="var(--blue)"
                  fill="transparent"
                  strokeWidth={stroke}
                  strokeDasharray={circumference + ' ' + circumference}
                  style={{ strokeDashoffset, transition: 'stroke-dashoffset 0.35s' }}
                  strokeLinecap="round"
                  r={normalizedRadius}
                  cx={radius}
                  cy={radius}
                />
              </svg>
              <div style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'var(--font-display)'
              }}>
                <span style={{ fontSize: '32px', fontWeight: 'bold', color: 'var(--blue)', lineHeight: 1 }}>{pct}%</span>
                <span style={{ fontSize: '13px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '1px', marginTop: '2px' }}>Complete</span>
              </div>
            </div>

            <div style={{ textAlign: 'center', marginTop: '24px', width: '100%' }}>
              <div style={{ fontSize: '22px', fontFamily: 'var(--font-display)', color: 'var(--ink)' }}>
                <strong>{completedCount}</strong> of <strong>{plural(challengeGoal, 'book')}</strong> finished
              </div>
              <div style={{ fontSize: '14px', color: 'var(--muted)', marginTop: '6px' }}>
                {plural(totalPagesRead, 'page')} read
              </div>

              <div style={{ marginTop: '20px' }}>
                {editing ? (
                  <form onSubmit={handleSaveGoal} className="deskPageForm" style={{ justifyContent: 'center' }}>
                    <label htmlFor="challenge-goal" className="srOnly">Books to finish this year</label>
                    <input id="challenge-goal" className="textInput deskPageInput" type="number" inputMode="numeric" value={newGoal} onChange={e => setNewGoal(e.target.value)} min="1" required autoFocus />
                    <button type="submit" className="btn btnPrimary btnSmall">Save</button>
                    <button type="button" onClick={() => { setEditing(false); setNewGoal(challengeGoal); }} className="btn btnQuiet btnSmall">Cancel</button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setEditing(true)} className="btn btnQuiet btnSmall">Change goal</button>
                )}
              </div>
            </div>
          </section>

          {/* Ledger of Completed books this year */}
          <section className="ledgerPanel" style={{ minHeight: 'auto' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: '24px', fontFamily: 'var(--font-display)' }}>Finished in {currentYear}</h3>
            {completedCount === 0 ? (
              <p className="pageSubtitle" style={{ margin: 0 }}>Nothing finished in {currentYear} yet. Books count once they have a finish date.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {completedThisYear.map(b => (
                  <Link key={b.id} to={`/book/${b.id}`} state={{ from: '/challenge' }} className="bookCard" style={{ margin: 0 }}>
                    <BookCover label={b.title} coverUrl={b.coverUrl} small />
                    <div>
                      <h4>{b.title}</h4>
                      <p>{b.author}</p>
                      <div className="tags">
                        <span>Finished {formatDate(b.finishedAt, { month: 'short', day: 'numeric' })}</span>
                        {parseInt(b.totalPages, 10) > 0 && <span>{plural(parseInt(b.totalPages, 10), 'page')}</span>}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

        </div>
      </div>
    </Shell>
  );
}

export function FriendsPage() {
  const [friendEmail, setFriendEmail] = React.useState('');
  const [friendships, setFriendships] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [inviteError, setInviteError] = React.useState('');
  const [inviteSuccess, setInviteSuccess] = React.useState('');
  const [editingFriendId, setEditingFriendId] = React.useState(null);
  const [newFriendName, setNewFriendName] = React.useState('');

  const currentUser = auth.currentUser;

  React.useEffect(() => {
    if (!currentUser) return;
    const q = query(
      collection(db, 'friendships'),
      where('users', 'array-contains', currentUser.uid)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setFriendships(data);
      setLoading(false);
    }, (err) => {
      console.error("Error loading friendships:", err);
      setLoading(false);
    });
    return unsubscribe;
  }, [currentUser]);

  const handleSendInvite = async (e) => {
    e.preventDefault();
    setInviteError('');
    setInviteSuccess('');
    const targetEmail = friendEmail.trim().toLowerCase();

    if (!targetEmail) return;
    if (targetEmail === currentUser.email.toLowerCase()) {
      setInviteError("You cannot invite yourself.");
      return;
    }

    try {
      const directorySnap = await getDoc(doc(db, 'userDirectory', targetEmail));

      if (!directorySnap.exists() || !directorySnap.data().uid) {
        setInviteError(`No account was found for ${targetEmail}. They need to create an account and sign in once before you can invite them.`);
        return;
      }

      const targetUid = directorySnap.data().uid;

      const uid1 = currentUser.uid < targetUid ? currentUser.uid : targetUid;
      const uid2 = currentUser.uid < targetUid ? targetUid : currentUser.uid;
      const friendshipId = `${uid1}_${uid2}`;

      const docRef = doc(db, 'friendships', friendshipId);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const existingData = docSnap.data();
        if (existingData.status === 'accepted') {
          setInviteError("You are already friends with this user.");
        } else {
          setInviteError("A friend request is already pending between you two.");
        }
        return;
      }

      const newFriendship = {
        users: [uid1, uid2],
        emails: [
          currentUser.uid === uid1 ? currentUser.email.toLowerCase() : targetEmail,
          currentUser.uid === uid2 ? currentUser.email.toLowerCase() : targetEmail
        ],
        uid1,
        uid2,
        email1: currentUser.uid === uid1 ? currentUser.email.toLowerCase() : targetEmail,
        email2: currentUser.uid === uid2 ? currentUser.email.toLowerCase() : targetEmail,
        status: currentUser.uid === uid1 ? 'pending_uid1_sent' : 'pending_uid2_sent',
        permissions: {
          [currentUser.uid]: { desk: true, stacks: true, archives: true, challenge: true, annals: true, commonplace: true, wishlist: true },
          [targetUid]: { desk: true, stacks: true, archives: true, challenge: true, annals: true, commonplace: true, wishlist: true }
        }
      };

      await setDoc(docRef, newFriendship);
      setInviteSuccess(`Request sent to ${targetEmail}. They will see it the next time they open Friends.`);
      setFriendEmail('');
    } catch (err) {
      console.error(err);
      setInviteError('The request could not be sent. Check your connection and try again.');
    }
  };

  const handleAcceptInvite = async (invite) => {
    try {
      await updateDoc(doc(db, 'friendships', invite.id), { status: 'accepted' });
      notify(`You and ${invite.friendEmail} are now friends.`, 'success');
    } catch (err) {
      console.error(err);
      notify('The request could not be accepted. Try again.', 'error');
    }
  };

  const removeFriendship = async (friendshipId, doneMessage) => {
    try {
      await deleteDoc(doc(db, 'friendships', friendshipId));
      setInviteSuccess('');
      if (doneMessage) notify(doneMessage);
    } catch (err) {
      console.error(err);
      notify('That could not be completed. Try again.', 'error');
    }
  };

  const handleRemoveFriend = async (friend) => {
    const name = friend.friendAlias || friend.friendEmail;
    const ok = await confirmDialog({ title: `Remove ${name}?`, message: 'You will stop seeing each other\'s libraries. You can send a new request later.', confirmLabel: 'Remove friend', danger: true });
    if (ok) removeFriendship(friend.id, `${name} was removed.`);
  };

  const handleTogglePermission = async (friendship, permissionName, currentValue) => {
    try {
      const fieldPath = `permissions.${currentUser.uid}.${permissionName}`;
      await updateDoc(doc(db, 'friendships', friendship.id), {
        [fieldPath]: !currentValue
      });
    } catch (err) {
      console.error(err);
      notify('Sharing could not be updated. Try again.', 'error');
    }
  };

  const handleSaveAlias = async (e, friendshipId) => {
    e.preventDefault();
    try {
      const fieldPath = `aliases.${currentUser.uid}`;
      await updateDoc(doc(db, 'friendships', friendshipId), {
        [fieldPath]: newFriendName.trim()
      });
      setEditingFriendId(null);
      setNewFriendName('');
    } catch (err) {
      console.error(err);
      notify('The name could not be saved. Try again.', 'error');
    }
  };

  if (loading) return <Shell><div className="pageView"><h2 className="pageTitle">Friends</h2><p className="pageSubtitle" role="status">Loading your friends</p></div></Shell>;

  const acceptedFriends = [];
  const incomingInvites = [];
  const outgoingInvites = [];

  friendships.forEach(f => {
    const isUid1 = currentUser.uid === f.uid1;
    const friendEmail = isUid1 ? f.email2 : f.email1;
    const friendUid = isUid1 ? f.uid2 : f.uid1;
    const friendAlias = f.aliases?.[currentUser.uid] || '';

    if (f.status === 'accepted') {
      acceptedFriends.push({ ...f, friendEmail, friendUid, friendAlias });
    } else if (f.status === 'pending_uid1_sent') {
      if (isUid1) {
        outgoingInvites.push({ ...f, friendEmail, friendUid, friendAlias });
      } else {
        incomingInvites.push({ ...f, friendEmail, friendUid, friendAlias });
      }
    } else if (f.status === 'pending_uid2_sent') {
      if (isUid1) {
        incomingInvites.push({ ...f, friendEmail, friendUid, friendAlias });
      } else {
        outgoingInvites.push({ ...f, friendEmail, friendUid, friendAlias });
      }
    }
  });

  const SHARE_OPTIONS = [
    { key: 'desk', label: 'On the Desk' },
    { key: 'stacks', label: 'The Stacks' },
    { key: 'archives', label: 'The Archives' },
    { key: 'annals', label: 'Reading Annals' },
    { key: 'challenge', label: 'Reading Challenge' },
    { key: 'commonplace', label: 'Commonplace Book' },
    { key: 'wishlist', label: 'Wishlist' },
  ];

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle">Friends</h2>
        <p className="pageSubtitle">See friends' libraries, and choose what each of them can see of yours.</p>

        <div className="narrowColumn friendsColumn">
          {incomingInvites.length > 0 && (
            <section className="ledgerPanel">
              <h3 className="sectionTitle">Friend Requests</h3>
              <ul className="plainList">
                {incomingInvites.map(invite => (
                  <li key={invite.id} className="requestRow">
                    <div><strong>{invite.friendEmail}</strong><span className="fieldHint">wants to connect</span></div>
                    <div className="cardActions">
                      <button type="button" onClick={() => removeFriendship(invite.id, 'Request declined.')} className="btn btnQuiet btnSmall">Decline</button>
                      <button type="button" onClick={() => handleAcceptInvite(invite)} className="btn btnPrimary btnSmall">Accept</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="ledgerPanel">
            <h3 className="sectionTitle">Your Friends</h3>
            {acceptedFriends.length === 0 ? (
              <p className="pageSubtitle" style={{ margin: 0 }}>No friends yet. Invite someone by email to share libraries.</p>
            ) : (
              <ul className="plainList friendList">
                {acceptedFriends.map(friend => {
                  const myPermissions = (friend.permissions && friend.permissions[currentUser.uid]) || {};
                  const sharedCount = SHARE_OPTIONS.filter(o => myPermissions[o.key]).length;
                  const name = friend.friendAlias || friend.friendEmail;
                  return (
                    <li key={friend.id} className="friendCard">
                      <div className="friendHead">
                        {editingFriendId === friend.id ? (
                          <form onSubmit={(e) => handleSaveAlias(e, friend.id)} className="deskPageForm friendRename">
                            <label htmlFor={`alias-${friend.id}`} className="srOnly">Name for {friend.friendEmail}</label>
                            <input id={`alias-${friend.id}`} className="textInput" type="text" value={newFriendName} onChange={e => setNewFriendName(e.target.value)} required autoFocus />
                            <button type="submit" className="btn btnPrimary btnSmall">Save</button>
                            <button type="button" onClick={() => setEditingFriendId(null)} className="btn btnQuiet btnSmall">Cancel</button>
                          </form>
                        ) : (
                          <div className="friendName">
                            <strong>{name}</strong>
                            {friend.friendAlias && <span className="fieldHint">{friend.friendEmail}</span>}
                          </div>
                        )}
                        <Link to={`/friends/${friend.friendUid}`} className="btn btnPrimary btnSmall">View library</Link>
                      </div>

                      <details className="friendSharing">
                        <summary>You share {sharedCount} of {SHARE_OPTIONS.length} sections</summary>
                        <div className="shareGrid">
                          {SHARE_OPTIONS.map(perm => (
                            <label key={perm.key} className="shareOption">
                              <input type="checkbox" checked={!!myPermissions[perm.key]} onChange={() => handleTogglePermission(friend, perm.key, !!myPermissions[perm.key])} />
                              {perm.label}
                            </label>
                          ))}
                        </div>
                        <div className="friendTools">
                          <button type="button" className="btn btnQuiet btnSmall" onClick={() => { setEditingFriendId(friend.id); setNewFriendName(friend.friendAlias || ''); }}>Rename</button>
                          <button type="button" className="btn btnDangerQuiet btnSmall" onClick={() => handleRemoveFriend(friend)}>Remove friend</button>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="ledgerPanel">
            <h3 className="sectionTitle">Invite a Friend</h3>
            <form onSubmit={handleSendInvite} className="inviteForm">
              <div className="field">
                <label className="fieldLabel" htmlFor="invite-email">Their email address</label>
                <input id="invite-email" className="textInput" type="email" autoComplete="off" value={friendEmail} onChange={e => setFriendEmail(e.target.value)} required aria-describedby="invite-hint" />
              </div>
              <button type="submit" className="btn btnPrimary">Send request</button>
            </form>
            <p className="fieldHint" id="invite-hint">They need a Benedict Library account under this address.</p>
            {inviteError && <p className="formError" role="alert">{inviteError}</p>}
            {inviteSuccess && <p className="formSuccess" role="status">{inviteSuccess}</p>}

            {outgoingInvites.length > 0 && (
              <>
                <h4 className="bookSubheading" style={{ marginTop: '18px' }}>Waiting for a reply</h4>
                <ul className="plainList">
                  {outgoingInvites.map(invite => (
                    <li key={invite.id} className="requestRow">
                      <div><strong>{invite.friendEmail}</strong></div>
                      <button type="button" onClick={() => removeFriendship(invite.id, 'Request withdrawn.')} className="btn btnQuiet btnSmall">Withdraw</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>
    </Shell>
  );
}

const FRIEND_TABS = [
  { id: 'desk', label: 'On the Desk' },
  { id: 'stacks', label: 'The Stacks' },
  { id: 'archives', label: 'The Archives' },
  { id: 'annals', label: 'Reading Annals' },
  { id: 'challenge', label: 'Reading Challenge' },
  { id: 'commonplace', label: 'Commonplace Book' },
  { id: 'wishlist', label: 'Wishlist' },
];

function FriendBookCard({ book, onCopy, children }) {
  return (
    <div className="detailCard friendBook">
      <div className="detailCover"><BookCover label={book.title} coverUrl={book.coverUrl} small /></div>
      <div className="detailMeta">
        <div className="detailTitleRow">
          <h4>{book.title}</h4>
          <Stars rating={book.rating} />
        </div>
        <div className="author">{book.author}</div>
        {children && <div className="tags">{children}</div>}
        <div className="cardActions friendBookActions">
          <button type="button" className="btn btnQuiet btnSmall" onClick={() => onCopy(book, 'Wishlist')} aria-label={`Add ${book.title} to your wishlist`}>Add to wishlist</button>
          <button type="button" className="btn btnQuiet btnSmall" onClick={() => onCopy(book, 'Queue')} aria-label={`Add ${book.title} to your queue`}>Add to queue</button>
        </div>
      </div>
    </div>
  );
}

export function FriendProfilePage() {
  const { friendId } = useParams();
  const currentUser = auth.currentUser;

  const [loading, setLoading] = React.useState(true);
  const [friendship, setFriendship] = React.useState(null);
  const [books, setBooks] = React.useState([]);
  const [booksState, setBooksState] = React.useState('loading');
  const [challengeGoal, setChallengeGoal] = React.useState(20);
  const [activeTab, setActiveTab] = React.useState('');

  const friendshipId = currentUser.uid < friendId ? `${currentUser.uid}_${friendId}` : `${friendId}_${currentUser.uid}`;

  const theirPermissions = (friendship && friendship.status === 'accepted' && friendship.permissions && friendship.permissions[friendId]) || null;
  const tabs = FRIEND_TABS.filter(tab => theirPermissions && theirPermissions[tab.id]);
  const sharesAnything = tabs.length > 0;
  const sharesChallenge = !!(theirPermissions && theirPermissions.challenge);

  const handleImportBook = async (book, targetStatus) => {
    try {
      const newBook = {
        title: book.title || '',
        author: book.author || '',
        coverUrl: book.coverUrl || '',
        type: book.type || 'Physical',
        status: targetStatus,
        inQueue: targetStatus === 'Queue',
        userId: currentUser.uid,
        addedAt: new Date().toISOString(),
        rating: 0,
        notes: '',
        currentPage: 0,
        totalPages: book.totalPages || 0,
        price: book.price || '',
        purchaseUrl: book.purchaseUrl || '',
        createdAt: new Date()
      };
      await addDoc(collection(db, 'books'), newBook);
      notify(`${book.title} was added to your ${targetStatus === 'Queue' ? 'queue' : 'wishlist'}.`, 'success');
    } catch (err) {
      console.error(err);
      notify('The book could not be added. Try again.', 'error');
    }
  };

  React.useEffect(() => {
    setLoading(true);
    return onSnapshot(doc(db, 'friendships', friendshipId), (snap) => {
      setFriendship(snap.exists() ? snap.data() : null);
      setLoading(false);
    }, (err) => {
      console.error(err);
      setFriendship(null);
      setLoading(false);
    });
  }, [friendshipId]);

  // The library is only readable once the friend shares at least one section.
  React.useEffect(() => {
    if (!sharesAnything) { setBooks([]); return undefined; }
    setBooksState('loading');
    return onSnapshot(query(collection(db, 'books'), where('userId', '==', friendId)), (snap) => {
      setBooks(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setBooksState('ready');
    }, (err) => {
      console.error(err);
      setBooks([]);
      setBooksState('error');
    });
  }, [friendId, sharesAnything]);

  React.useEffect(() => {
    if (!sharesChallenge) return undefined;
    return onSnapshot(doc(db, 'users', friendId, 'settings', 'challenge'), (snap) => {
      if (snap.exists()) setChallengeGoal(snap.data().goal || 20);
    }, (err) => console.error(err));
  }, [friendId, sharesChallenge]);

  if (loading) return <Shell><div className="pageView"><p className="pageSubtitle" role="status">Opening the library</p></div></Shell>;

  if (!friendship || friendship.status !== 'accepted') {
    return (
      <Shell>
        <div className="pageView">
          <h2 className="pageTitle">Not shared with you</h2>
          <p className="pageSubtitle">You can only see the libraries of people who have accepted your friend request.</p>
          <Link to="/friends" className="btn btnPrimary">Go to Friends</Link>
        </div>
      </Shell>
    );
  }

  const friendEmail = currentUser.uid === friendship.uid1 ? friendship.email2 : friendship.email1;
  const friendAlias = (friendship.aliases && friendship.aliases[currentUser.uid]) || '';
  const friendName = friendAlias || friendEmail;
  const current = tabs.some(t => t.id === activeTab) ? activeTab : (tabs[0] ? tabs[0].id : '');

  const held = ['Owned', 'On Loan', 'Currently Reading', 'Borrowed'];
  const stacks = sortBooks(books.filter(b => b.type === 'Physical' && held.includes(b.status)), 'title');
  const archives = sortBooks(books.filter(b => (b.type === 'Ebook' || b.type === 'Audiobook') && held.includes(b.status)), 'title');
  const currentlyReading = books.find(b => b.status === 'Currently Reading');
  const annals = books.filter(b => b.finishedAt).sort((x, y) => dateValue(y.finishedAt) - dateValue(x.finishedAt));
  const commonplaceQuotes = books.flatMap(b => (Array.isArray(b.quotes) ? b.quotes : []).map(q => ({ ...q, bookTitle: b.title, bookAuthor: b.author })))
    .sort((x, y) => new Date(y.addedAt || 0) - new Date(x.addedAt || 0));
  const wishlist = sortBooks(books.filter(b => b.status === 'Wishlist'), 'title');

  const bookList = (list, emptyText, extra) => (
    list.length === 0 ? <div className="emptyState">{emptyText}</div> : (
      <>
        <p className="resultCount">{plural(list.length, 'book')}</p>
        <div className="detailList stacksList">
          {list.map(b => <FriendBookCard key={b.id} book={b} onCopy={handleImportBook}>{extra ? extra(b) : null}</FriendBookCard>)}
        </div>
      </>
    )
  );

  let tabBody = null;
  if (booksState === 'loading') {
    tabBody = <p className="pageSubtitle" role="status">Loading</p>;
  } else if (booksState === 'error') {
    tabBody = <div className="emptyState">This library could not be loaded. {friendName} may have changed what they share.</div>;
  } else if (current === 'desk') {
    const cur = currentlyReading ? parseInt(currentlyReading.currentPage, 10) || 0 : 0;
    const tot = currentlyReading ? parseInt(currentlyReading.totalPages, 10) || 0 : 0;
    const pct = tot > 0 ? Math.min(100, Math.max(0, Math.round((cur / tot) * 100))) : null;
    tabBody = !currentlyReading ? <div className="emptyState">Nothing on the desk right now.</div> : (
      <div className="detailList">
        <FriendBookCard book={currentlyReading} onCopy={handleImportBook}>
          {currentlyReading.series && <span className="tag-series">{currentlyReading.series}{currentlyReading.seriesNumber ? `, book ${currentlyReading.seriesNumber}` : ''}</span>}
          {pct !== null ? <span>Page {cur} of {tot} ({pct}%)</span> : <span>Currently reading</span>}
        </FriendBookCard>
      </div>
    );
  } else if (current === 'stacks') {
    tabBody = bookList(stacks, 'No physical books to show.');
  } else if (current === 'archives') {
    tabBody = bookList(archives, 'No ebooks or audiobooks to show.', b => <span>{b.type}</span>);
  } else if (current === 'annals') {
    tabBody = bookList(annals, 'No finished books yet.', b => <span>Finished {formatDate(b.finishedAt, { month: 'short', day: 'numeric', year: 'numeric' })}</span>);
  } else if (current === 'wishlist') {
    tabBody = bookList(wishlist, 'The wishlist is empty.', b => (
      <>
        {b.price && <span className="tag-wishlist">{b.price}</span>}
        {b.purchaseUrl && <a className="purchase-link" href={b.purchaseUrl} target="_blank" rel="noopener noreferrer">Where to buy</a>}
      </>
    ));
  } else if (current === 'challenge') {
    const currentYear = new Date().getFullYear();
    const done = annals.filter(b => yearOf(b.finishedAt) === currentYear).length;
    const pct = challengeGoal > 0 ? Math.min(100, Math.round((done / challengeGoal) * 100)) : 0;
    tabBody = (
      <section className="ledgerPanel friendChallenge">
        <div className="friendChallengeFigure">{pct}%</div>
        <p><strong>{done}</strong> of <strong>{plural(challengeGoal, 'book')}</strong> finished in {currentYear}</p>
        <div className="progressBarBg" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${currentYear} reading challenge`}>
          <div className="progressBarFill" style={{ width: `${pct}%`, height: '100%' }} />
        </div>
      </section>
    );
  } else if (current === 'commonplace') {
    tabBody = commonplaceQuotes.length === 0 ? <div className="emptyState">No passages saved yet.</div> : (
      <>
        <p className="resultCount">{plural(commonplaceQuotes.length, 'passage')}</p>
        <div className="quoteGrid">
          {commonplaceQuotes.map((q, idx) => (
            <blockquote key={idx} className="panel quotePanel">
              <p>{q.text}</p>
              <footer>
                <span>{q.bookTitle}{q.bookAuthor ? `, ${q.bookAuthor}` : ''}{q.page ? `, p. ${q.page}` : ''}</span>
                {q.notes && <span className="quoteTheme">{q.notes}</span>}
              </footer>
            </blockquote>
          ))}
        </div>
      </>
    );
  }

  return (
    <Shell>
      <div className="pageView">
        <h2 className="pageTitle friendTitle">{friendName}</h2>
        <p className="pageSubtitle">{friendAlias ? `${friendEmail}. ` : ''}Showing what they have chosen to share with you.</p>

        {!sharesAnything ? (
          <div className="emptyState">{friendName} is not sharing any part of their library with you yet.</div>
        ) : (
          <>
            <div className="tabRow" role="tablist" aria-label="Shared sections">
              {tabs.map(tab => (
                <button key={tab.id} type="button" role="tab" aria-selected={current === tab.id} className={current === tab.id ? 'tabButton active' : 'tabButton'} onClick={() => setActiveTab(tab.id)}>
                  {tab.label}
                </button>
              ))}
            </div>
            <div role="tabpanel">{tabBody}</div>
          </>
        )}
      </div>
    </Shell>
  );
}

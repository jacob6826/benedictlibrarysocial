import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { doc, setDoc, addDoc, collection, deleteDoc } from 'firebase/firestore';
import { db, auth } from './firebase';
import { useLibrary } from './App';
import { Shell } from './Header';
import { todayISO } from './dates';
import { BookCover, RatingInput, notify, confirmDialog } from './ui';
import GoodreadsImporter from './GoodreadsImporter';
import JSONImporter from './JSONImporter';

const newBook = () => ({
  title: '',
  author: '',
  type: 'Physical',
  status: 'Owned',
  inQueue: false,
  location: '',
  tags: '',
  series: '',
  seriesNumber: '',
  cataloged: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  startedAt: '',
  finishedAt: '',
  provenance: '',
  reading: '',
  ownership: '',
  coverUrl: '',
  isbn: '',
  borrower: '',
  lentAt: '',
  dueAt: '',
  loans: [],
  rating: 0,
  price: '',
  purchaseUrl: '',
  quotes: [],
  currentPage: '',
  totalPages: '',
  readingSessions: []
});

const STATUS_OPTIONS = [
  ['Owned', 'Owned'],
  ['Currently Reading', 'Currently reading'],
  ['Queue', 'In the reading queue'],
  ['Wishlist', 'Wishlist'],
  ['Borrowed', 'Borrowed from someone'],
  ['On Loan', 'On loan to someone'],
  ['Gifted', 'Gifted away'],
  ['Sold', 'Sold'],
  ['Donated', 'Donated'],
];

/** Searches Google Books, then Open Library, and returns up to six matches in one shape. */
async function searchBooks(text) {
  const results = [];
  try {
    const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(text)}&maxResults=6&printType=books`);
    if (res.ok) {
      const data = await res.json();
      (data.items || []).forEach(entry => {
        const info = entry.volumeInfo || {};
        if (!info.title) return;
        const ids = info.industryIdentifiers || [];
        const isbn = (ids.find(i => i.type === 'ISBN_13') || ids.find(i => i.type === 'ISBN_10') || {}).identifier || '';
        results.push({
          key: `g-${entry.id}`,
          title: info.subtitle ? `${info.title}: ${info.subtitle}` : info.title,
          author: (info.authors || []).join(', '),
          year: (info.publishedDate || '').slice(0, 4),
          isbn,
          totalPages: info.pageCount ? String(info.pageCount) : '',
          coverUrl: info.imageLinks?.thumbnail ? info.imageLinks.thumbnail.replace('http:', 'https:') : '',
        });
      });
    }
  } catch (e) {
    console.error('Google Books search failed:', e);
  }
  if (results.length > 0) return results;

  const olRes = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(text)}&limit=6&fields=key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median`);
  if (!olRes.ok) throw new Error(`Open Library responded ${olRes.status}`);
  const olData = await olRes.json();
  return (olData.docs || []).filter(d => d.title).map(d => ({
    key: `o-${d.key}`,
    title: d.title,
    author: (d.author_name || []).join(', '),
    year: d.first_publish_year ? String(d.first_publish_year) : '',
    isbn: (d.isbn || []).find(i => i.length === 13) || (d.isbn || [])[0] || '',
    totalPages: d.number_of_pages_median ? String(d.number_of_pages_median) : '',
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '',
  }));
}

export default function BookForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { allBooks } = useLibrary();
  const existing = id ? allBooks.find(b => b.id === id) : null;
  const [formData, setFormData] = useState(newBook);
  const [loadedId, setLoadedId] = useState(null);
  const [fetchingCover, setFetchingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showOtherLocation, setShowOtherLocation] = useState(false);
  const [showOtherSeries, setShowOtherSeries] = useState(false);

  // Look up a book by title, author or ISBN
  const [lookupText, setLookupText] = useState('');
  const [lookupResults, setLookupResults] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);

  // Barcode scanner states
  const [scanning, setScanning] = useState(false);
  const [scanner, setScanner] = useState(null);
  const scannerRef = useRef(null);

  // Sync scanner reference
  useEffect(() => {
    scannerRef.current = scanner;
  }, [scanner]);

  // Clean up scanner camera stream on component unmount
  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        const s = scannerRef.current;
        try {
          let shouldStop = true;
          if (typeof s.getState === 'function') {
            const state = s.getState();
            // Html5QrcodeScannerState: 2 is SCANNING, 3 is PAUSED
            if (state !== 2 && state !== 3) {
              shouldStop = false;
            }
          }
          if (shouldStop) {
            s.stop().catch(err => console.error("Error stopping scanner on unmount (promise):", err));
          }
        } catch (err) {
          console.error("Error stopping scanner on unmount (sync):", err);
        }
      }
    };
  }, []);


  const startScanner = async () => {
    setScanning(true);
    try {
      // The scanner is large, so it is only downloaded when someone asks for it.
      const { Html5Qrcode } = await import('html5-qrcode');
      const html5QrCode = new Html5Qrcode("scanner-reader");
      setScanner(html5QrCode);
      await html5QrCode.start(
        { facingMode: "environment" }, // Rear camera
        {
          fps: 10,
          qrbox: { width: 260, height: 160 } // Optimized rectangle bounding box for 1D barcodes
        },
        (decodedText) => {
          handleBarcodeDecoded(decodedText, html5QrCode);
        },
        () => {
          // Frames without a readable barcode are expected; nothing to do.
        }
      );
    } catch (err) {
      console.error(err);
      notify('The camera could not be opened. Allow camera access for this site, or type the ISBN instead.', 'error');
      setScanning(false);
      setScanner(null);
    }
  };

  const stopScanner = () => {
    if (scanner) {
      try {
        let shouldStop = true;
        if (typeof scanner.getState === 'function') {
          const state = scanner.getState();
          if (state !== 2 && state !== 3) {
            shouldStop = false;
          }
        }
        if (shouldStop) {
          scanner.stop().then(() => {
            setScanner(null);
            setScanning(false);
          }).catch(err => {
            console.error("Failed to stop scanner cleanly:", err);
            setScanning(false);
            setScanner(null);
          });
        } else {
          setScanner(null);
          setScanning(false);
        }
      } catch (err) {
        console.error("Failed to stop scanner cleanly (sync):", err);
        setScanning(false);
        setScanner(null);
      }
    } else {
      setScanning(false);
    }
  };

  const handleBarcodeDecoded = async (isbnCode, qrScannerInstance) => {
    const cleanIsbn = isbnCode.trim().replace(/-/g, '');
    if (!cleanIsbn) return;
    
    // Stop the scanner stream immediately to prevent duplicate runs
    if (qrScannerInstance) {
      try {
        let shouldStop = true;
        if (typeof qrScannerInstance.getState === 'function') {
          const state = qrScannerInstance.getState();
          if (state !== 2 && state !== 3) {
            shouldStop = false;
          }
        }
        if (shouldStop) {
          await qrScannerInstance.stop();
        }
      } catch (e) {
        console.error("Error stopping scanner in handleBarcodeDecoded:", e);
      }
    }
    setScanning(false);
    setScanner(null);
    
    // Fetch details
    await handleFetchMetadataByIsbn(cleanIsbn);
  };


  const handleFetchMetadataByIsbn = async (cleanIsbn) => {
    setFetchingCover(true);
    try {
      let title = '';
      let author = '';
      let pageCount = '';
      let coverUrl = '';
      let description = '';

      // 1. Google Books API query
      const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}&maxResults=1`);
      if (gbRes.ok) {
        const gbData = await gbRes.json();
        if (gbData.items && gbData.items.length > 0) {
          const info = gbData.items[0].volumeInfo;
          title = info.title || '';
          if (info.subtitle) title += `: ${info.subtitle}`;
          author = info.authors ? info.authors.join(', ') : '';
          pageCount = info.pageCount ? String(info.pageCount) : '';
          coverUrl = info.imageLinks?.thumbnail ? info.imageLinks.thumbnail.replace('http:', 'https:') : '';
          description = info.description || '';
        }
      }

      // 2. Open Library API fallback
      if (!title) {
        const olRes = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${cleanIsbn}&format=json&jscmd=data`);
        if (olRes.ok) {
          const olData = await olRes.json();
          const bookKey = `ISBN:${cleanIsbn}`;
          if (olData[bookKey]) {
            const book = olData[bookKey];
            title = book.title || '';
            author = book.authors ? book.authors.map(a => a.name).join(', ') : '';
            pageCount = book.number_of_pages ? String(book.number_of_pages) : '';
            coverUrl = book.cover?.large || book.cover?.medium || '';
            description = book.notes || '';
          }
        }
      }

      if (title) {
        setFormData(prev => ({
          ...prev,
          title: title || prev.title,
          author: author || prev.author,
          isbn: cleanIsbn,
          totalPages: pageCount || prev.totalPages,
          coverUrl: coverUrl || prev.coverUrl,
          provenance: description ? `Automatic Import: ${description}\n\n${prev.provenance}` : prev.provenance
        }));
        notify(`Details loaded for "${title}".`, 'success');
      } else {
        setFormData(prev => ({ ...prev, isbn: cleanIsbn }));
        notify(`No details were found online for ISBN ${cleanIsbn}. The ISBN has been filled in; enter the rest by hand.`, 'info');
      }
    } catch (err) {
      console.error(err);
      setFormData(prev => ({ ...prev, isbn: cleanIsbn }));
      notify(`The lookup for ISBN ${cleanIsbn} failed. The ISBN has been filled in; enter the rest by hand.`, 'error');
    }
    setFetchingCover(false);
  };


  const handleLookup = async () => {
    const text = lookupText.trim();
    if (!text) return;
    const digits = text.replace(/[-\s]/g, '');
    if (/^(\d{9}[\dXx]|\d{13})$/.test(digits)) {
      setLookupResults(null);
      await handleFetchMetadataByIsbn(digits);
      return;
    }
    setLookingUp(true);
    try {
      setLookupResults(await searchBooks(text));
    } catch (err) {
      console.error(err);
      setLookupResults(null);
      notify('The search failed. Check your connection, or enter the details by hand.', 'error');
    }
    setLookingUp(false);
  };

  const applyLookupResult = (r) => {
    setFormData(prev => ({
      ...prev,
      title: r.title || prev.title,
      author: r.author || prev.author,
      isbn: r.isbn || prev.isbn,
      totalPages: r.totalPages || prev.totalPages,
      coverUrl: r.coverUrl || prev.coverUrl,
    }));
    setLookupResults(null);
    setLookupText('');
    notify(`Details filled in for "${r.title}". Check them, then save.`, 'success');
  };

  const allLocations = Array.from(new Set([
    'Living Room Shelf', 
    'Office', 
    'Bedroom', 
    ...allBooks.map(b => b.location).filter(Boolean)
  ]));

  const allSeries = Array.from(new Set(
    allBooks.map(b => b.series).filter(Boolean)
  )).sort();

  const allBorrowers = Array.from(new Set(
    allBooks.flatMap(b => {
      const active = b.borrower ? [b.borrower] : [];
      const past = Array.isArray(b.loans) ? b.loans.map(l => l.borrower) : [];
      return [...active, ...past];
    }).filter(Boolean)
  )).sort();


  // Fill the form once for the book being edited. Later background updates must not overwrite typing.
  useEffect(() => {
    if (!id || !existing || loadedId === id) return;
    const data = { ...existing };
    delete data.id;
    // Backward compatibility for old "Queue" status
    if (data.status === 'Queue') {
      data.status = 'Owned';
      data.inQueue = true;
    }
    setFormData({
      ...newBook(),
      ...data,
      inQueue: Boolean(data.inQueue),
      tags: Array.isArray(data.tags) ? data.tags.join(', ') : (data.tags || '')
    });
    setShowOtherLocation(Boolean(data.location) && !allLocations.includes(data.location));
    setLoadedId(id);
  }, [id, existing, loadedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFetchCover = async () => {
    if (!formData.title && !formData.isbn) return notify('Enter a title or ISBN first.', 'error');
    setFetchingCover(true);
    try {
      let url = null;

      // 1. If ISBN is provided, try OpenLibrary directly for the highest quality cover
      if (formData.isbn) {
        const cleanIsbn = formData.isbn.replace(/-/g, '').trim();
        const olRes = await fetch(`https://openlibrary.org/search.json?isbn=${cleanIsbn}`);
        const olData = await olRes.json();
        const coverId = olData.docs?.[0]?.cover_i;
        if (coverId) url = `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`;
        
        // Try Google Books by ISBN if OL fails
        if (!url) {
          const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanIsbn}&maxResults=1`);
          const gbData = await gbRes.json();
          url = gbData.items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
        }
      }

      // 2. Try Google Books with a relaxed text search (much better hit rate than intitle:)
      if (!url && formData.title) {
        const q = `${formData.title} ${formData.author || ''}`.trim();
        const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=1`);
        const data = await res.json();
        url = data.items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
      }

      // 3. Try OpenLibrary text search as a final fallback
      if (!url && formData.title) {
        const olRes = await fetch(`https://openlibrary.org/search.json?title=${encodeURIComponent(formData.title)}${formData.author ? '&author='+encodeURIComponent(formData.author) : ''}&limit=1`);
        if (olRes.ok) {
          const olData = await olRes.json();
          const coverId = olData.docs?.[0]?.cover_i;
          if (coverId) url = `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`;
        }
      }

      if (url) {
        setFormData(prev => ({ ...prev, coverUrl: url.replace('http:', 'https:') }));
        notify('Cover found.', 'success');
      } else {
        notify('No cover was found. You can paste an image address instead.', 'info');
      }
    } catch (e) {
      notify('The cover search failed. Check your connection or try an ISBN.', 'error');
    }
    setFetchingCover(false);
  };


  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const next = { ...prev, [name]: value };
      if (name === 'status' && value === 'Queue') {
        next.inQueue = true;
      }
      if (name === 'status' && value === 'On Loan' && !next.lentAt) {
        next.lentAt = todayISO();
      }
      if (name === 'status' && value === 'Currently Reading' && !next.startedAt) {
        next.startedAt = todayISO();
      }
      return next;
    });
  };

  const goBack = (fallback) => {
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    // Clean up lending and wishlist fields if the book is not active in those states
    const cleanedFormData = { ...formData };
    if (cleanedFormData.status !== 'On Loan') {
      cleanedFormData.borrower = '';
      cleanedFormData.lentAt = '';
      cleanedFormData.dueAt = '';
    }
    if (cleanedFormData.status !== 'Wishlist') {
      cleanedFormData.price = '';
      cleanedFormData.purchaseUrl = '';
    }

    const dataToSave = {
      ...cleanedFormData,
      title: cleanedFormData.title.trim(),
      author: cleanedFormData.author.trim(),
      currentPage: cleanedFormData.currentPage === '' ? '' : parseInt(cleanedFormData.currentPage, 10),
      totalPages: cleanedFormData.totalPages === '' ? '' : parseInt(cleanedFormData.totalPages, 10),
      tags: cleanedFormData.tags.split(',').map(t => t.trim()).filter(t => t),
      userId: auth.currentUser ? auth.currentUser.uid : null
    };

    setSaving(true);
    try {
      if (id) {
        await setDoc(doc(db, 'books', id), dataToSave, { merge: true });
        notify('Changes saved.', 'success');
        goBack(`/book/${id}`);
      } else {
        const created = await addDoc(collection(db, 'books'), { ...dataToSave, createdAt: new Date() });
        notify(`"${dataToSave.title}" was added to the library.`, 'success');
        navigate(`/book/${created.id}`, { replace: true });
      }
    } catch (err) {
      console.error(err);
      notify('The book could not be saved. Check your connection and try again.', 'error');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirmDialog({ title: `Delete "${formData.title || 'this book'}"?`, message: 'Its notes, passages and reading log go with it. This cannot be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await deleteDoc(doc(db, 'books', id));
      notify('The book was deleted.');
      navigate('/', { replace: true });
    } catch (err) {
      console.error(err);
      notify('The book could not be deleted. Try again.', 'error');
    }
  };

  if (id && !existing && loadedId !== id) {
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

  const seriesIsCustom = showOtherSeries || (formData.series && !allSeries.includes(formData.series));
  const locationIsCustom = showOtherLocation || (formData.location && !allLocations.includes(formData.location));
  const isPhysical = formData.type === 'Physical';
  const busy = fetchingCover || lookingUp;

  return (
    <Shell>
      <div className="pageView formPage">
        <h2 className="pageTitle">{id ? 'Edit Book' : 'Add a Book'}</h2>
        {!id && <p className="pageSubtitle">Search for the book or scan its barcode to fill in the details, or type them yourself.</p>}

        <form onSubmit={handleSubmit} className="bookForm">
          {!id && (
          <section className="formSection" aria-labelledby="form-find">
            <h3 id="form-find">Find the book</h3>
            <div className="lookupRow">
              <div className="field">
                <label className="fieldLabel" htmlFor="book-lookup">Title, author or ISBN</label>
                <input
                  id="book-lookup"
                  className="textInput"
                  type="search"
                  value={lookupText}
                  onChange={e => setLookupText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleLookup(); } }}
                  autoComplete="off"
                />
              </div>
              <button type="button" className="btn btnPrimary" onClick={handleLookup} disabled={busy || !lookupText.trim()}>
                {busy ? 'Searching' : 'Search'}
              </button>
              <button type="button" className="btn btnQuiet" onClick={scanning ? stopScanner : startScanner}>
                {scanning ? 'Stop scanning' : 'Scan barcode'}
              </button>
            </div>

            {scanning && (
              <div className="scannerBox">
                <div id="scanner-reader" />
                <p>Center the barcode on the back of the book inside the frame.</p>
              </div>
            )}

            {lookupResults && (
              lookupResults.length === 0 ? (
                <p className="fieldHint" role="status">No matches. Try fewer words, or enter the details below.</p>
              ) : (
                <ul className="lookupResults" aria-label="Search results">
                  {lookupResults.map(r => (
                    <li key={r.key}>
                      <button type="button" className="lookupResult" onClick={() => applyLookupResult(r)}>
                        {r.coverUrl ? <img src={r.coverUrl} alt="" loading="lazy" /> : <span className="lookupNoCover" aria-hidden="true" />}
                        <span className="lookupText">
                          <strong>{r.title}</strong>
                          <span>{[r.author, r.year].filter(Boolean).join(' · ') || 'Author unrecorded'}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </section>
          )}

          <section className="formSection" aria-labelledby="form-essentials">
            <h3 id="form-essentials">Essentials</h3>
            <div className="essentialsRow">
              <BookCover label={formData.title || 'Cover'} coverUrl={formData.coverUrl} />
              <div className="essentialsFields">
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-title">Title</label>
                  <input id="book-title" className="textInput" name="title" value={formData.title} onChange={handleChange} required />
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-author">Author</label>
                  <input id="book-author" className="textInput" name="author" value={formData.author} onChange={handleChange} required />
                </div>
              </div>
            </div>

            <div className="form-grid-2col">
              <div className="field">
                <label className="fieldLabel" htmlFor="book-type">Format</label>
                <select id="book-type" className="textInput" name="type" value={formData.type} onChange={handleChange}>
                  <option>Physical</option>
                  <option>Ebook</option>
                  <option>Audiobook</option>
                </select>
              </div>
              <div className="field">
                <label className="fieldLabel" htmlFor="book-status">Status</label>
                <select id="book-status" className="textInput" name="status" value={formData.status} onChange={handleChange}>
                  {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </div>

            {formData.status === 'Wishlist' && (
              <fieldset className="formSubsection">
                <legend>Wishlist details</legend>
                <div className="form-grid-price-url">
                  <div className="field">
                    <label className="fieldLabel" htmlFor="book-price">Price <span className="fieldOptional">optional</span></label>
                    <input id="book-price" className="textInput" name="price" value={formData.price || ''} onChange={handleChange} placeholder="$19.99" />
                  </div>
                  <div className="field">
                    <label className="fieldLabel" htmlFor="book-purchase">Where to buy <span className="fieldOptional">optional</span></label>
                    <input id="book-purchase" className="textInput" type="url" name="purchaseUrl" value={formData.purchaseUrl || ''} onChange={handleChange} placeholder="https://" />
                  </div>
                </div>
              </fieldset>
            )}

            {formData.status === 'On Loan' && (
              <fieldset className="formSubsection">
                <legend>Loan details</legend>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-borrower">Borrower</label>
                  <input id="book-borrower" className="textInput" name="borrower" value={formData.borrower || ''} onChange={handleChange} list="borrowers-list" required />
                  <datalist id="borrowers-list">
                    {allBorrowers.map(b => <option key={b} value={b} />)}
                  </datalist>
                </div>
                <div className="form-grid-2col">
                  <div className="field">
                    <label className="fieldLabel" htmlFor="book-lent">Date lent</label>
                    <input id="book-lent" className="textInput" type="date" name="lentAt" value={formData.lentAt || ''} onChange={handleChange} required />
                  </div>
                  <div className="field">
                    <label className="fieldLabel" htmlFor="book-due">Date due <span className="fieldOptional">optional</span></label>
                    <input id="book-due" className="textInput" type="date" name="dueAt" value={formData.dueAt || ''} onChange={handleChange} />
                  </div>
                </div>
              </fieldset>
            )}

            {formData.status !== 'Queue' && (
              <label className={`checkRow${formData.inQueue ? ' isChecked' : ''}`}>
                <input type="checkbox" checked={Boolean(formData.inQueue)} onChange={e => setFormData(prev => ({ ...prev, inQueue: e.target.checked }))} />
                <span><strong>Add to the Reading Queue</strong><span className="fieldHint">Lists this book among what to read next.</span></span>
              </label>
            )}

            {isPhysical && (
              <div className="field">
                <label className="fieldLabel" htmlFor="book-location">Location <span className="fieldOptional">optional</span></label>
                <select
                  id="book-location"
                  className="textInput"
                  value={locationIsCustom ? 'Other...' : (formData.location || '')}
                  onChange={(e) => {
                    if (e.target.value === 'Other...') {
                      setShowOtherLocation(true);
                      if (allLocations.includes(formData.location)) setFormData(prev => ({ ...prev, location: '' }));
                    } else {
                      setShowOtherLocation(false);
                      setFormData(prev => ({ ...prev, location: e.target.value }));
                    }
                  }}
                >
                  <option value="">Unassigned</option>
                  {allLocations.map(loc => loc && <option key={loc} value={loc}>{loc}</option>)}
                  <option value="Other...">A new location</option>
                </select>
                {locationIsCustom && (
                  <input className="textInput" name="location" aria-label="New location name" value={formData.location} onChange={handleChange} placeholder="Name the shelf or room" />
                )}
              </div>
            )}
          </section>

          <details className="formDetails" open={Boolean(id) || undefined}>
            <summary>More details</summary>
            <div className="formDetailsBody">
              <div className="field">
                <span className="fieldLabel" id="book-rating-label">Rating</span>
                <RatingInput labelledBy="book-rating-label" value={formData.rating} onChange={rating => setFormData(prev => ({ ...prev, rating }))} />
              </div>

              <div className="form-grid-series">
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-series">Series</label>
                  <select
                    id="book-series"
                    className="textInput"
                    value={seriesIsCustom ? 'Other...' : (formData.series || '')}
                    onChange={(e) => {
                      if (e.target.value === 'Other...') {
                        setShowOtherSeries(true);
                        if (allSeries.includes(formData.series)) setFormData(prev => ({ ...prev, series: '' }));
                      } else {
                        setShowOtherSeries(false);
                        setFormData(prev => ({ ...prev, series: e.target.value }));
                      }
                    }}
                  >
                    <option value="">None</option>
                    {allSeries.map(s => <option key={s} value={s}>{s}</option>)}
                    <option value="Other...">A new series</option>
                  </select>
                  {seriesIsCustom && (
                    <input className="textInput" name="series" aria-label="New series name" value={formData.series} onChange={handleChange} placeholder="Name the series" />
                  )}
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-series-number">Number in series</label>
                  <input id="book-series-number" className="textInput" name="seriesNumber" inputMode="decimal" value={formData.seriesNumber || ''} onChange={handleChange} />
                </div>
              </div>

              <div className="field">
                <label className="fieldLabel" htmlFor="book-tags">Tags</label>
                <input id="book-tags" className="textInput" name="tags" value={formData.tags} onChange={handleChange} placeholder="First Edition, Signed, Hardcover" aria-describedby="book-tags-hint" />
                <span className="fieldHint" id="book-tags-hint">Separate tags with commas.</span>
              </div>

              <div className="form-grid-2col">
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-total-pages">Total pages</label>
                  <input id="book-total-pages" className="textInput" type="number" inputMode="numeric" name="totalPages" value={formData.totalPages ?? ''} onChange={handleChange} min="1" />
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-current-page">Current page</label>
                  <input id="book-current-page" className="textInput" type="number" inputMode="numeric" name="currentPage" value={formData.currentPage ?? ''} onChange={handleChange} min="0" />
                </div>
              </div>

              <div className="form-grid-2col">
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-started">Date started</label>
                  <input id="book-started" className="textInput" type="date" name="startedAt" value={formData.startedAt || ''} onChange={handleChange} />
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-finished">Date finished</label>
                  <input id="book-finished" className="textInput" type="date" name="finishedAt" value={formData.finishedAt || ''} onChange={handleChange} aria-describedby="book-finished-hint" />
                  <span className="fieldHint" id="book-finished-hint">A finish date adds the book to your Annals.</span>
                </div>
              </div>

              <div className="form-grid-2col">
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-isbn">ISBN</label>
                  <input id="book-isbn" className="textInput" name="isbn" inputMode="numeric" value={formData.isbn || ''} onChange={handleChange} />
                </div>
                <div className="field">
                  <label className="fieldLabel" htmlFor="book-cataloged">Cataloged</label>
                  <input id="book-cataloged" className="textInput" name="cataloged" value={formData.cataloged || ''} onChange={handleChange} />
                </div>
              </div>

              <div className="field">
                <label className="fieldLabel" htmlFor="book-cover">Cover image address</label>
                <div className="inputWithButton">
                  <input id="book-cover" className="textInput" type="url" name="coverUrl" value={formData.coverUrl || ''} onChange={handleChange} placeholder="https://" />
                  <button type="button" className="btn btnQuiet" onClick={handleFetchCover} disabled={fetchingCover}>
                    {fetchingCover ? 'Searching' : 'Find cover'}
                  </button>
                </div>
              </div>

              <div className="field">
                <label className="fieldLabel" htmlFor="book-provenance">Provenance and notes</label>
                <textarea id="book-provenance" className="textInput" name="provenance" value={formData.provenance || ''} onChange={handleChange} />
              </div>
              <div className="field">
                <label className="fieldLabel" htmlFor="book-reading">Reading notes</label>
                <textarea id="book-reading" className="textInput" name="reading" value={formData.reading || ''} onChange={handleChange} />
              </div>
              <div className="field">
                <label className="fieldLabel" htmlFor="book-ownership">Ownership details</label>
                <textarea id="book-ownership" className="textInput" name="ownership" value={formData.ownership || ''} onChange={handleChange} />
              </div>
            </div>
          </details>

          <div className="formActionsBar">
            {id && <button type="button" onClick={handleDelete} className="btn btnDangerQuiet">Delete</button>}
            <button type="submit" className="btn btnPrimary" disabled={saving}>{saving ? 'Saving' : id ? 'Save changes' : 'Add to library'}</button>
          </div>
        </form>

        {!id && (
          <section className="formSection importSection" aria-labelledby="form-import">
            <h3 id="form-import">Import many books</h3>
            <p className="fieldHint">Bring in a Goodreads export, or restore a Benedict Library backup file.</p>
            <div className="importButtons">
              <GoodreadsImporter />
              <JSONImporter />
            </div>
          </section>
        )}
      </div>
    </Shell>
  );
}

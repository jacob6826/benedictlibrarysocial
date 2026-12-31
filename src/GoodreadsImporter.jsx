import React, { useState } from 'react';
import { collection, addDoc, writeBatch, doc, query, where, getDocs } from 'firebase/firestore';
import { db, auth } from './firebase';
import { Modal, notify, confirmDialog } from './ui';
import { todayISO } from './dates';

function parseCSV(text) {
  let p = '', row = [''], ret = [row], i = 0, r = 0, s = !0, l;
  for (l of text) {
    if ('"' === l) {
      if (s && l === p) row[i] += l;
      s = !s;
    } else if (',' === l && s) l = row[++i] = '';
    else if ('\n' === l && s) {
      if ('\r' === p) row[i] = row[i].slice(0, -1);
      row = ret[++r] = [l = '']; i = 0;
    } else row[i] += l;
    p = l;
  }
  return ret.filter(r => r.length > 1 || r[0].trim() !== ''); // remove empty rows
}

export default function GoodreadsImporter({ onComplete }) {
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [forceAudiobook, setForceAudiobook] = useState(false);
  const [forceFinished, setForceFinished] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setImporting(true);
    setProgress('Reading file...');

    const text = await file.text();
    const rows = parseCSV(text);
    if (rows.length < 2) {
      notify('That file is empty or is not a Goodreads CSV export.', 'error');
      setImporting(false);
      return;
    }

    const headers = rows[0].map(h => h.trim());
    const dataRows = rows.slice(1);

    setProgress(`Parsing ${dataRows.length} books...`);

    const pending = [];
    let count = 0;

    for (const row of dataRows) {
      const getVal = (colName) => {
        const idx = headers.indexOf(colName);
        return idx !== -1 && row[idx] ? row[idx].trim() : '';
      };

      const title = getVal('Title');
      const author = getVal('Author');
      if (!title) continue;

      let type = 'Physical';
      if (forceAudiobook) {
        type = 'Audiobook';
      } else {
        const binding = getVal('Binding').toLowerCase();
        if (binding.includes('kindle') || binding.includes('ebook')) type = 'Ebook';
        if (binding.includes('audio')) type = 'Audiobook';
      }

      let status = 'Owned';
      if (forceFinished) {
        status = 'Owned';
      } else {
        const shelf = getVal('Exclusive Shelf').toLowerCase();
        if (shelf === 'read') status = 'Owned';
        if (shelf === 'currently-reading') status = 'Currently Reading';
        if (shelf === 'to-read') status = 'Queue';
      }

      let finishedAt = getVal('Date Read');
      if (finishedAt) {
        // Goodreads uses YYYY/MM/DD, input type="date" needs YYYY-MM-DD
        finishedAt = finishedAt.replace(/\//g, '-');
      } else if (forceFinished) {
        const dateAdded = getVal('Date Added');
        finishedAt = dateAdded ? dateAdded.replace(/\//g, '-') : todayISO();
      }

      let cataloged = getVal('Date Added');
      if (!cataloged) {
         cataloged = new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      }

      let readingLog = getVal('My Review');
      if (getVal('My Rating')) {
        readingLog = `Rating: ${getVal('My Rating')}/5\n${readingLog}`.trim();
      }

      const series = getVal('Series') || getVal('sereies');
      const seriesNumber = getVal('Series Number') || getVal('number of the book in the sereies') || getVal('Book Number');

      const bookData = {
        title,
        author,
        type,
        status,
        location: 'Imported',
        tags: getVal('Bookshelves').split(',').map(t => t.trim()).filter(t => t),
        cataloged,
        startedAt: '',
        finishedAt,
        provenance: getVal('Private Notes'),
        reading: readingLog,
        ownership: '',
        coverUrl: '',
        series,
        seriesNumber,
        createdAt: new Date(),
        userId: auth.currentUser ? auth.currentUser.uid : null
      };

      pending.push(bookData);
      count++;
    }

    setProgress(`Adding ${count} books`);

    let saved = 0;
    try {
      // Firestore accepts at most 500 writes at a time.
      for (let i = 0; i < pending.length; i += 400) {
        const batch = writeBatch(db);
        pending.slice(i, i + 400).forEach(book => batch.set(doc(collection(db, 'books')), book));
        await batch.commit();
        saved += Math.min(400, pending.length - i);
        setProgress(`Added ${saved} of ${count}`);
      }
      notify(`Imported ${count} ${count === 1 ? 'book' : 'books'}.`, 'success');
    } catch (err) {
      console.error(err);
      notify(saved > 0 ? `The import stopped after ${saved} of ${count} books. Check your connection before trying again.` : 'The import could not be saved. Check your connection and try again.', 'error');
    }

    setImporting(false);
    setProgress('');
    if (onComplete) onComplete();
  };

  const handleClearImported = async () => {
    const ok = await confirmDialog({ title: 'Delete imported books?', message: 'Every book whose location is still "Imported" will be deleted. This cannot be undone.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    setShowModal(false);
    setImporting(true);
    setProgress('Clearing...');
    try {
      const q = query(
        collection(db, 'books'), 
        where('location', '==', 'Imported'),
        where('userId', '==', auth.currentUser ? auth.currentUser.uid : null)
      );
      const querySnapshot = await getDocs(q);
      const ids = querySnapshot.docs.map(docSnap => docSnap.id);
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach(bookId => batch.delete(doc(db, 'books', bookId)));
        await batch.commit();
      }
      notify(`Deleted ${ids.length} imported ${ids.length === 1 ? 'book' : 'books'}.`, 'success');
    } catch (err) {
      console.error(err);
      notify('The imported books could not be deleted. Try again.', 'error');
    }
    setImporting(false);
    setProgress('');
  };

  return (
    <>
      <button type="button" className="btn btnQuiet" onClick={() => setShowModal(true)} disabled={importing}>
        {importing ? progress : 'Import from Goodreads'}
      </button>

      {showModal && (
        <Modal title="Import from Goodreads" onClose={() => setShowModal(false)}>
          <p className="dialogMessage">Choose the CSV file from Goodreads (My Books, then Import and export). Imported books get the location "Imported".</p>
          <div className="modalOptions">
            <label className="checkRow">
              <input type="checkbox" checked={forceAudiobook} onChange={e => setForceAudiobook(e.target.checked)} />
              <span><strong>Import everything as audiobooks</strong><span className="fieldHint">Use for a list that is all audio.</span></span>
            </label>
            <label className="checkRow">
              <input type="checkbox" checked={forceFinished} onChange={e => setForceFinished(e.target.checked)} />
              <span><strong>Mark everything as finished</strong><span className="fieldHint">Fills in a finish date so the books appear in your Annals.</span></span>
            </label>
          </div>
          <div className="dialogActions modalActions">
            <button type="button" className="btn btnDangerQuiet" onClick={handleClearImported}>Delete earlier import</button>
            <label className="btn btnPrimary fileButton">
              Choose CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                className="srOnly"
                onChange={(e) => {
                  handleFileChange(e);
                  setShowModal(false);
                }}
                disabled={importing}
              />
            </label>
          </div>
        </Modal>
      )}
    </>
  );
}

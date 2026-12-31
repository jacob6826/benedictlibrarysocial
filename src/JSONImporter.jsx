import React, { useState } from 'react';
import { db, auth } from './firebase';
import { collection, writeBatch, doc } from 'firebase/firestore';
import { Modal, notify } from './ui';

export default function JSONImporter({ onComplete }) {
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [showModal, setShowModal] = useState(false);

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setImporting(true);
    setProgress('Reading file...');

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const fileContent = event.target.result;
        const booksArray = JSON.parse(fileContent);

        if (!Array.isArray(booksArray)) {
          notify('That file is not a Benedict Library backup. It should contain a list of books.', 'error');
          setImporting(false);
          setProgress('');
          return;
        }

        setProgress(`Parsing ${booksArray.length} books...`);

        const currentUser = auth.currentUser;
        if (!currentUser) {
          notify('Log in before importing books.', 'error');
          setImporting(false);
          setProgress('');
          return;
        }

        const booksToSave = booksArray.map(b => {
          let tagsArray = [];
          if (Array.isArray(b.tags)) {
            tagsArray = b.tags;
          } else if (typeof b.tags === 'string' && b.tags.trim()) {
            tagsArray = b.tags.split(',').map(t => t.trim()).filter(t => t);
          }

          return {
            title: b.title || 'Untitled Book',
            author: b.author || 'Unknown Author',
            type: b.type || 'Physical',
            status: b.status || 'Owned',
            inQueue: b.inQueue || (b.status === 'Queue'),
            location: b.location || '',
            tags: tagsArray,
            series: b.series || '',
            seriesNumber: b.seriesNumber || '',
            cataloged: b.cataloged || new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
            startedAt: b.startedAt || '',
            finishedAt: b.finishedAt || '',
            provenance: b.provenance || '',
            reading: b.reading || '',
            ownership: b.ownership || '',
            coverUrl: b.coverUrl || '',
            isbn: b.isbn || '',
            borrower: b.borrower || '',
            lentAt: b.lentAt || '',
            dueAt: b.dueAt || '',
            loans: Array.isArray(b.loans) ? b.loans : [],
            rating: b.rating !== undefined ? Number(b.rating) : 0,
            price: b.price || '',
            purchaseUrl: b.purchaseUrl || '',
            quotes: Array.isArray(b.quotes) ? b.quotes : [],
            currentPage: b.currentPage || '',
            totalPages: b.totalPages || '',
            readingSessions: Array.isArray(b.readingSessions) ? b.readingSessions : [],
            userId: currentUser.uid,
            createdAt: new Date()
          };
        });

        setProgress(`Importing ${booksToSave.length} books...`);

        const CHUNK_SIZE = 400;
        let count = 0;
        for (let i = 0; i < booksToSave.length; i += CHUNK_SIZE) {
          const chunk = booksToSave.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          chunk.forEach(book => {
            const docRef = doc(collection(db, 'books'));
            batch.set(docRef, book);
            count++;
          });
          await batch.commit();
          setProgress(`Saved ${count} of ${booksToSave.length} books...`);
        }

        notify(`Imported ${booksToSave.length} ${booksToSave.length === 1 ? 'book' : 'books'}.`, 'success');
        if (onComplete) onComplete();
      } catch (err) {
        console.error(err);
        notify('That file could not be imported. Make sure it is a Benedict Library backup.', 'error');
      } finally {
        setImporting(false);
        setProgress('');
      }
    };

    reader.onerror = () => {
      notify('The file could not be read.', 'error');
      setImporting(false);
      setProgress('');
    };

    reader.readAsText(file);
  };

  return (
    <>
      <button type="button" className="btn btnQuiet" onClick={() => setShowModal(true)} disabled={importing}>
        {importing ? progress : 'Restore a backup'}
      </button>

      {showModal && (
        <Modal title="Restore a backup" onClose={() => setShowModal(false)}>
          <p className="dialogMessage">Choose a Benedict Library backup file (JSON). Its books are added to your library; nothing already there is changed.</p>
          <div className="dialogActions">
            <button type="button" className="btn btnQuiet" onClick={() => setShowModal(false)}>Cancel</button>
            <label className="btn btnPrimary fileButton">
              Choose backup file
              <input
                type="file"
                accept=".json,application/json"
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

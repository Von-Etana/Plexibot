'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';

interface JournalNote {
  id: string;
  positionId: string;
  note: string;
  tags: string[];
  createdAt: string;
}

export default function JournalPage() {
  const [notes, setNotes] = useState<JournalNote[]>([]);
  const [filter, setFilter] = useState('');
  const [positionId, setPositionId] = useState(
    '00000000-0000-4000-8000-000000000001',
  );
  const [note, setNote] = useState('');
  const [tags, setTags] = useState('breakout, review');
  const [error, setError] = useState<string | null>(null);

  async function loadNotes() {
    try {
      const data = await apiFetch<{ notes: JournalNote[] }>('/journal');
      setNotes(data.notes);
    } catch {
      // Unauthenticated
    }
  }

  useEffect(() => {
    void loadNotes();
  }, []);

  async function addNote(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/journal', {
        method: 'POST',
        body: JSON.stringify({
          positionId,
          note,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      setNote('');
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note');
    }
  }

  const filtered = notes.filter(
    (n) =>
      !filter ||
      n.note.toLowerCase().includes(filter.toLowerCase()) ||
      n.tags.some((t) => t.toLowerCase().includes(filter.toLowerCase())),
  );

  return (
    <section aria-labelledby="journal-heading">
      <h1 id="journal-heading">Trade Journal</h1>
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}

      <div className="grid">
        <div className="card">
          <h2>Add Note</h2>
          <form onSubmit={addNote}>
            <div className="field">
              <label htmlFor="j-pos">Position ID</label>
              <input
                id="j-pos"
                required
                value={positionId}
                onChange={(e) => setPositionId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="j-note">Note</label>
              <textarea
                id="j-note"
                rows={4}
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="j-tags">Tags (comma-separated)</label>
              <input
                id="j-tags"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Save Note
            </button>
          </form>
        </div>

        <div className="card">
          <h2>Entries</h2>
          <div className="field">
            <label htmlFor="j-filter">Filter by keyword or tag</label>
            <input
              id="j-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          {filtered.length === 0 ? (
            <p>No journal entries match.</p>
          ) : (
            <ul>
              {filtered.map((item) => (
                <li key={item.id} style={{ marginBottom: '0.75rem' }}>
                  <div>{item.note}</div>
                  <small style={{ color: 'var(--text-muted)' }}>
                    Tags: {item.tags.join(', ') || 'none'}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

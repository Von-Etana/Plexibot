'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../lib/api';
import { BookIcon } from '../../components/ui/Icons';

interface JournalNote {
  id: string;
  positionId: string;
  note: string;
  tags: string[];
  createdAt: string;
}

interface PositionOption {
  id: string;
  symbol: string;
  side: string;
}

const QUICK_TAGS = ['breakout', 'plan-followed', 'early-exit', 'volatility', 'news'];

export default function JournalPage() {
  const [notes, setNotes] = useState<JournalNote[]>([]);
  const [positions, setPositions] = useState<PositionOption[]>([]);
  const [filter, setFilter] = useState('');
  const [positionId, setPositionId] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function loadNotes() {
    try {
      const data = await apiFetch<{ notes: JournalNote[] }>('/journal');
      setNotes(data.notes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load journal entries.');
    }
  }

  useEffect(() => {
    const prefill = new URLSearchParams(window.location.search).get('positionId');
    if (prefill) setPositionId(prefill);
    void loadNotes();
    void apiFetch<{ positions: PositionOption[] }>('/dashboard')
      .then((d) => setPositions(d.positions ?? []))
      .catch(() => {
        // Ignore if unauthenticated
      });
  }, []);

  function toggleQuickTag(tag: string) {
    const list = tags.split(',').map((t) => t.trim()).filter(Boolean);
    const next = list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag];
    setTags(next.join(', '));
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/journal', {
        method: 'POST',
        body: JSON.stringify({
          positionId,
          note,
          tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        }),
      });
      setNote('');
      setTags('');
      setMessage('Journal note saved.');
      await loadNotes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note');
    }
  }

  const activeTags = tags.split(',').map((t) => t.trim()).filter(Boolean);
  const filtered = notes.filter(
    (n) =>
      !filter ||
      n.note.toLowerCase().includes(filter.toLowerCase()) ||
      n.tags.some((t) => t.toLowerCase().includes(filter.toLowerCase())),
  );

  return (
    <section className="page-shell" aria-labelledby="journal-heading">
      <div className="page-header">
        <div>
          <p className="eyebrow">Post-Trade Review</p>
          <h1 id="journal-heading">Trade Journal</h1>
          <p className="muted">Log execution notes against positions and tag patterns to sharpen your edge.</p>
        </div>
        <span className="badge">{notes.length} {notes.length === 1 ? 'Entry' : 'Entries'}</span>
      </div>

      {error && <div className="alert alert-danger" role="alert"><span>{error}</span></div>}
      {message && <div className="alert" role="status"><span>{message}</span></div>}

      <div className="grid">
        <form onSubmit={addNote} className="bento-card">
          <div className="card-header">
            <h2 className="card-title">Log Trade Note</h2>
            <BookIcon size={19} style={{ color: 'var(--accent)' }} />
          </div>

          {positions.length > 0 && (
            <div className="field">
              <label htmlFor="j-pick">Pick an Open Position</label>
              <select id="j-pick" value={positionId} onChange={(e) => setPositionId(e.target.value)}>
                <option value="">Select position or type ID below…</option>
                {positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.symbol} ({p.side}) · {p.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor="j-pos">Position ID</label>
            <input id="j-pos" required placeholder="Position ID" value={positionId} onChange={(e) => setPositionId(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="j-note">Execution Note</label>
            <textarea id="j-note" rows={4} required placeholder="What went right? Did you follow the plan?" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="j-tags">Tags</label>
            <input id="j-tags" placeholder="breakout, plan-followed" value={tags} onChange={(e) => setTags(e.target.value)} />
            <div className="chip-row" style={{ marginTop: '0.35rem' }}>
              {QUICK_TAGS.map((t) => (
                <button key={t} type="button" className={`chip${activeTags.includes(t) ? ' active' : ''}`} onClick={() => toggleQuickTag(t)}>
                  #{t}
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Save Journal Note
          </button>
        </form>

        <div className="bento-card">
          <div className="card-header">
            <h2 className="card-title">Saved Entries</h2>
          </div>
          <div className="field">
            <label htmlFor="j-filter">Filter by keyword or tag</label>
            <input id="j-filter" placeholder="Search notes or #tags…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {filtered.length === 0 ? (
            <p className="muted">No journal entries match your filter.</p>
          ) : (
            <div style={{ display: 'grid', gap: '0.7rem' }}>
              {filtered.map((item) => (
                <article key={item.id} className="tx-bento-tile">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <code className="tabular" style={{ fontSize: '0.74rem', color: 'var(--accent)' }}>
                      pos:{item.positionId.slice(0, 10)}
                    </code>
                    <small className="muted" style={{ fontSize: '0.72rem' }}>
                      {new Date(item.createdAt).toLocaleDateString()}
                    </small>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.88rem' }}>{item.note}</p>
                  {item.tags.length > 0 && (
                    <div className="chip-row">
                      {item.tags.map((tag) => (
                        <button key={tag} type="button" className="chip" onClick={() => setFilter(tag)}>
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

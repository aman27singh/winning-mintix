import React, { useEffect, useState } from 'react';

export default function AdminPage() {
  const [servers, setServers] = useState([]);
  const [trainId, setTrainId] = useState('1');
  const [botCount, setBotCount] = useState(5);
  const [ahead, setAhead] = useState(false);
  const [removeCount, setRemoveCount] = useState(5);
  const [fromFront, setFromFront] = useState(false);
  const [slotStats, setSlotStats] = useState({ slotSize: 2000, totalInQueue: 0, slots: [], now: Date.now(), nextSlotDropAt: Date.now() });
  const [loading, setLoading] = useState(false);
  const baseUrl = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001';

  const loadServers = async () => {
    try {
      const res = await fetch(`${baseUrl}/api/queue/servers`);
      const data = await res.json();
      setServers(data.servers || []);
    } catch (e) {
      console.error('Failed to load servers', e);
    }
  };

  const loadSlots = async (tid) => {
    try {
      const res = await fetch(`${baseUrl}/api/queue/slots/${tid}`);
      const data = await res.json();
      setSlotStats(data);
    } catch (e) {
      console.error('Failed to load slot stats', e);
    }
  };

  const rebalance = async () => {
    setLoading(true);
    try {
      await fetch(`${baseUrl}/api/queue/rebalance`, { method: 'POST' });
      await loadServers();
    } finally {
      setLoading(false);
    }
  };

  const addBots = async () => {
    setLoading(true);
    try {
      await fetch(`${baseUrl}/api/queue/add-bots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trainId: parseInt(trainId, 10), count: parseInt(botCount, 10), ahead }),
      });
      await loadServers();
    } finally {
      setLoading(false);
    }
  };

  const removeBots = async () => {
    setLoading(true);
    try {
      await fetch(`${baseUrl}/api/queue/remove-bots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trainId: parseInt(trainId, 10), count: parseInt(removeCount, 10), fromFront }),
      });
      await loadServers();
    } finally {
      setLoading(false);
    }
  };

  const clearQueue = async () => {
    setLoading(true);
    try {
      await fetch(`${baseUrl}/api/queue/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trainId: parseInt(trainId, 10) }),
      });
      await loadServers();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServers();
    loadSlots(parseInt(trainId, 10));
    const t1 = setInterval(loadServers, 5000);
    const t2 = setInterval(() => loadSlots(parseInt(trainId, 10)), 5000);
    return () => { clearInterval(t1); clearInterval(t2); };
  }, []);

  useEffect(() => {
    loadSlots(parseInt(trainId, 10));
  }, [trainId]);

  return (
    <div style={{ maxWidth: 800, margin: '20px auto', fontFamily: 'Inter, sans-serif' }}>
      <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 16 }}>Admin</h1>

      <section style={{ marginBottom: 24, padding: 16, border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Server Loads</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {servers.map((s) => (
            <div key={s.id} style={{ padding: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}>
              <div style={{ fontWeight: 600 }}>Server {s.id}</div>
              <div>Load: {s.load} / {s.capacity}</div>
              <div>
                <div style={{ height: 8, background: '#e5e7eb', borderRadius: 4, marginTop: 8 }}>
                  <div style={{ height: 8, width: `${Math.min(100, Math.round((s.load / s.capacity) * 100))}%`, background: '#3b82f6', borderRadius: 4 }} />
                </div>
              </div>
            </div>
          ))}
          {servers.length === 0 && <div>No servers reported.</div>}
        </div>
        <button onClick={rebalance} disabled={loading} style={{ marginTop: 12, padding: '8px 12px', background: '#3b82f6', color: '#fff', border: 0, borderRadius: 6, cursor: 'pointer' }}>
          {loading ? 'Rebalancing...' : 'Rebalance'}
        </button>
      </section>

      <section style={{ padding: 16, border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Add Bots</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <label>
            Train ID
            <input type="number" value={trainId} onChange={(e) => setTrainId(e.target.value)} style={{ marginLeft: 8, padding: 6, border: '1px solid #e5e7eb', borderRadius: 6 }} />
          </label>
          <label>
            Count
            <input type="number" value={botCount} onChange={(e) => setBotCount(e.target.value)} style={{ marginLeft: 8, padding: 6, border: '1px solid #e5e7eb', borderRadius: 6 }} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={ahead} onChange={(e) => setAhead(e.target.checked)} />
            Insert ahead (push current users back)
          </label>
          <button onClick={addBots} disabled={loading} style={{ padding: '8px 12px', background: '#10b981', color: '#fff', border: 0, borderRadius: 6, cursor: 'pointer' }}>
            {loading ? 'Adding...' : 'Add Bots'}
          </button>
        </div>
      </section>

      <section style={{ marginTop: 16, padding: 16, border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Remove Bots</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <label>
            Train ID
            <input type="number" value={trainId} onChange={(e) => setTrainId(e.target.value)} style={{ marginLeft: 8, padding: 6, border: '1px solid #e5e7eb', borderRadius: 6 }} />
          </label>
          <label>
            Count
            <input type="number" value={removeCount} onChange={(e) => setRemoveCount(e.target.value)} style={{ marginLeft: 8, padding: 6, border: '1px solid #e5e7eb', borderRadius: 6 }} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={fromFront} onChange={(e) => setFromFront(e.target.checked)} />
            Remove from front first
          </label>
          <button onClick={removeBots} disabled={loading} style={{ padding: '8px 12px', background: '#ef4444', color: '#fff', border: 0, borderRadius: 6, cursor: 'pointer' }}>
            {loading ? 'Removing...' : 'Remove Bots'}
          </button>
        </div>
      </section>

      <section style={{ marginTop: 16, padding: 16, border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Slot Distribution</h2>
        <div style={{ marginBottom: 8, color: '#6b7280' }}>
          Slot size: {slotStats.slotSize} • Total in queue: {slotStats.totalInQueue}
        </div>
        <div style={{ marginBottom: 12, color: '#6b7280' }}>
          Next slot drop in: {Math.max(0, Math.ceil(((slotStats.nextSlotDropAt || Date.now()) - Date.now()) / 1000))}s
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {slotStats.slots && slotStats.slots.length > 0 ? (
            slotStats.slots.map(({ slot, users }) => (
              <div key={slot} style={{ padding: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}>
                <div style={{ fontWeight: 600 }}>Slot {slot}</div>
                <div>{users} users</div>
                <div>
                  <div style={{ height: 8, background: '#e5e7eb', borderRadius: 4, marginTop: 8 }}>
                    <div style={{ height: 8, width: `${Math.min(100, Math.round((users / slotStats.slotSize) * 100))}%`, background: '#8b5cf6', borderRadius: 4 }} />
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div>No users in queue.</div>
          )}
        </div>
      </section>

      <section style={{ marginTop: 16, padding: 16, border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Danger Zone</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <label>
            Train ID
            <input type="number" value={trainId} onChange={(e) => setTrainId(e.target.value)} style={{ marginLeft: 8, padding: 6, border: '1px solid #e5e7eb', borderRadius: 6 }} />
          </label>
          <button onClick={clearQueue} disabled={loading} style={{ padding: '8px 12px', background: '#111827', color: '#fff', border: 0, borderRadius: 6, cursor: 'pointer' }}>
            {loading ? 'Clearing...' : 'Clear Entire Queue'}
          </button>
        </div>
      </section>
    </div>
  );
}



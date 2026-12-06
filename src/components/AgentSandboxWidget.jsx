import React, { useState, useEffect, useRef } from 'react';

const AgentSandboxWidget = ({ isOpen: externalIsOpen, setIsOpen: externalSetIsOpen }) => {
  const [internalIsOpen, setInternalIsOpen] = useState(false);

  // Safe fallback if parent component doesn't pass isOpen/setIsOpen props
  const isOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  const setIsOpen = externalSetIsOpen !== undefined ? externalSetIsOpen : setInternalIsOpen;

  const [query, setQuery] = useState('Analyze enterprise delivery experience');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState(null);
  const [sandboxStatus, setSandboxStatus] = useState('checking');

  // Status is checked only when the modal opens, so visitors who never open
  // the sandbox don't wake n8n.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setSandboxStatus('checking');
    fetch('/api/sandbox-status')
      .then((r) => r.json())
      .then((d) => { if (!cancelled) setSandboxStatus(d.status); })
      .catch(() => { if (!cancelled) setSandboxStatus('warming'); });
    return () => { cancelled = true; };
  }, [isOpen]);

  // ---- Draggable trigger pill ----
  const POS_KEY = 'n8nSandboxPillPos';
  const [pillPos, setPillPos] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(POS_KEY));
      return saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : null;
    } catch {
      return null;
    }
  });
  const pillDrag = useRef({
    active: false, moved: false, startX: 0, startY: 0,
    originX: 0, originY: 0, w: 0, h: 0, last: null
  });

  const clampPos = (x, y, w, h) => ({
    x: Math.min(Math.max(8, x), window.innerWidth - w - 8),
    y: Math.min(Math.max(8, y), window.innerHeight - h - 8),
  });

  useEffect(() => {
    const onResize = () => {
      setPillPos((p) => (p ? clampPos(p.x, p.y, pillDrag.current.w || 200, pillDrag.current.h || 44) : p));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onPillPointerDown = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pillDrag.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      w: rect.width,
      h: rect.height,
      last: null,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPillPointerMove = (e) => {
    const d = pillDrag.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return; // small movements count as a click
    d.moved = true;
    d.last = clampPos(d.originX + dx, d.originY + dy, d.w, d.h);
    setPillPos(d.last);
  };

  const onPillPointerUp = (e) => {
    const d = pillDrag.current;
    if (!d.active) return;
    d.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (d.moved && d.last) {
      try {
        window.localStorage.setItem(POS_KEY, JSON.stringify(d.last));
      } catch {
        // Storage can be blocked. The pill still works, it just won't remember its position.
      }
    }
  };

  const onPillClick = () => {
    // A drag also fires a click on release, so ignore that one.
    if (pillDrag.current.moved) {
      pillDrag.current.moved = false;
      return;
    }
    setIsOpen(true);
  };

  const quickPrompts = [
    'Summarize OCI Certifications',
    'Analyze enterprise delivery experience',
    'What are Raja core AI tech stacks?'
  ];

  const WEBHOOK_URL = '/api/sandbox';

  const handleRunAgent = async (e, presetText) => {
    if (e) e.preventDefault();
    const activeQuery = presetText || query;
    if (!activeQuery.trim()) return;

    if (presetText) setQuery(presetText);
    setLoading(true);
    setResponse(null);

    try {
      const res = await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ prompt: activeQuery }),
      });

      if (res.status === 429) {
        throw new Error('This demo has reached its hourly limit. Please try again later.');
      }
      if (res.status === 502 || res.status === 504) {
        throw new Error('The sandbox is warming up. Please try again in about 30 seconds.');
      }
      if (!res.ok) {
        throw new Error('The sandbox is temporarily unavailable. Please try again shortly.');
      }

      const rawData = await res.json();
      const payload = Array.isArray(rawData) ? rawData[0] : rawData;

      const outputText =
        payload?.output ||
        payload?.text ||
        (typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2));

      const steps = Array.isArray(payload?.executionSteps)
        ? payload.executionSteps
        : [
            { node: 'Webhook', status: 'success' },
            { node: 'AI Agent (Groq)', status: 'success' },
            { node: 'Code in JavaScript', status: 'success' },
            { node: 'Respond to Webhook', status: 'success' }
          ];

      setResponse({ output: outputText, executionSteps: steps });
    } catch (err) {
      console.error('Sandbox Execution Error:', err);
      setResponse({
        output: err.message,
        executionSteps: [{ node: 'Webhook Request', status: 'error' }]
      });
    } finally {
      setLoading(false);
    }
  };

  // ---- Canvas: mirrors the live n8n workflow ----
  // Main chain on the middle row, Gmail branch above the If node's true output,
  // Groq model below the AI Agent. Sandbox requests take the false branch.
  const topoNodes = [
    { id: 'webhook', x: 20, y: 118, title: 'Webhook', sub: 'POST /trigger', icon: '⚡', color: '#ec4899' },
    { id: 'if', x: 180, y: 118, title: 'If', sub: 'Route by type', icon: '⑂', color: '#22c55e' },
    { id: 'gmail', x: 340, y: 20, title: 'Send a message', sub: 'send: message', icon: '✉', color: '#ea4335' },
    { id: 'respond1', x: 500, y: 20, title: 'Respond to Webhook1', sub: '200 OK payload', icon: '↩', color: '#06b6d4' },
    { id: 'agent', x: 340, y: 118, title: 'AI Agent', sub: 'Orchestrator + LLM', icon: '🤖', color: '#8b5cf6' },
    { id: 'code', x: 500, y: 118, title: 'Code in JavaScript', sub: 'JSON formatter', icon: '{ }', color: '#f59e0b' },
    { id: 'respond', x: 660, y: 118, title: 'Respond to Webhook', sub: '200 OK payload', icon: '↩', color: '#06b6d4' },
    { id: 'groq', x: 210, y: 230, title: 'Groq Chat Model', sub: 'Model', icon: '9', color: '#f97316' }
  ];

  const topoEdges = [
    { from: 'webhook', to: 'if', d: 'M150 150 L180 150' },
    { from: 'if', to: 'gmail', d: 'M310 137 C 325 137, 325 52, 340 52' },
    { from: 'if', to: 'agent', d: 'M310 163 C 325 163, 325 150, 340 150' },
    { from: 'gmail', to: 'respond1', d: 'M470 52 L500 52' },
    { from: 'agent', to: 'code', d: 'M470 150 L500 150' },
    { from: 'code', to: 'respond', d: 'M630 150 L660 150' },
    { from: 'groq', to: 'agent', d: 'M275 230 L380 182', dashed: true }
  ];

  // Which canvas nodes actually ran, based on the steps the API returned.
  // The If node and the Groq model run whenever the agent runs, so they count too.
  // Gmail and the second Respond node never run for sandbox requests.
  const ranNodes = (() => {
    const ran = new Set();
    const steps = response?.executionSteps;
    if (!steps || steps[0]?.status === 'error') return ran;
    steps.forEach((step) => {
      const n = String(step.node || '').toLowerCase();
      if (n.includes('webhook') && !n.includes('respond')) ran.add('webhook');
      if (n.includes('agent')) { ran.add('agent'); ran.add('if'); ran.add('groq'); }
      if (n.includes('code')) ran.add('code');
      if (n.includes('respond') && !n.includes('webhook1')) ran.add('respond');
    });
    return ran;
  })();

  const topoState = (id) => {
    const isError = response?.executionSteps?.[0]?.status === 'error';
    if (loading) {
      return id === 'webhook'
        ? { border: '#fbbf24', glow: '0 0 14px rgba(251, 191, 36, 0.25)', dot: '#fbbf24' }
        : { border: 'rgba(71, 85, 105, 0.7)', glow: 'none', dot: '#64748b' };
    }
    if (isError && id === 'webhook') return { border: '#f43f5e', glow: '0 0 14px rgba(244, 63, 94, 0.3)', dot: '#f43f5e' };
    if (ranNodes.has(id)) return { border: '#10b981', glow: '0 0 14px rgba(16, 185, 129, 0.22)', dot: '#10b981' };
    return { border: 'rgba(71, 85, 105, 0.7)', glow: 'none', dot: '#64748b' };
  };

  // A connector lights up only when both of its ends ran
  const edgeColorFor = (e) =>
    !loading && ranNodes.has(e.from) && ranNodes.has(e.to) ? '#10b981' : '#334155';

  return (
    <>
      {/* 1. Floating Trigger Pill Button (draggable, hidden when modal is open) */}
      {!isOpen && (
        <button
          type="button"
          aria-label="Open live n8n sandbox. Drag to move."
          title="Drag to move"
          onPointerDown={onPillPointerDown}
          onPointerMove={onPillPointerMove}
          onPointerUp={onPillPointerUp}
          onPointerCancel={onPillPointerUp}
          onClick={onPillClick}
          style={{
            position: 'fixed',
            ...(pillPos ? { left: pillPos.x, top: pillPos.y } : { left: 24, bottom: 24 }),
            zIndex: 35,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 18px 10px 12px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(11, 19, 36, 0.92)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(6, 182, 212, 0.45)',
            boxShadow: '0 8px 25px rgba(0, 0, 0, 0.5), 0 0 15px rgba(6, 182, 212, 0.2)',
            color: '#22d3ee',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'grab',
            touchAction: 'none',
            userSelect: 'none',
            fontFamily: 'system-ui, -apple-system, sans-serif'
          }}
        >
          <span aria-hidden="true" style={{ color: '#475569', fontSize: '12px', letterSpacing: '-2px', lineHeight: 1 }}>⋮⋮</span>
          <span
            aria-hidden="true"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: '#10b981',
              boxShadow: '0 0 8px #10b981'
            }}
          />
          <span>Live n8n sandbox</span>
        </button>
      )}

      {/* 2. Modal Overlay */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(3, 7, 18, 0.85)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            overflowY: 'auto'
          }}
        >
          {/* Modal Card */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '940px',
              maxHeight: '92vh',
              overflowY: 'auto',
              padding: '28px',
              borderRadius: '18px',
              backgroundColor: '#0d1323',
              border: '1px solid rgba(6, 182, 212, 0.28)',
              boxShadow: '0 25px 60px rgba(0, 0, 0, 0.75), 0 0 40px rgba(6, 182, 212, 0.12)',
              color: '#f1f5f9',
              fontFamily: 'system-ui, -apple-system, sans-serif',
              boxSizing: 'border-box',
              position: 'relative'
            }}
          >
            {/* Header Row with Close Button */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ padding: '5px 12px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', backgroundColor: 'rgba(8, 51, 68, 0.85)', color: '#22d3ee', border: '1px solid rgba(6, 182, 212, 0.35)' }}>
                  LIVE n8n AGENTIC SANDBOX
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: sandboxStatus === 'online' ? '#34d399' : '#fbbf24' }}>
                  <span>{loading ? 'Executing...' : sandboxStatus === 'online' ? 'Sandbox online' : sandboxStatus === 'checking' ? 'Checking status' : 'Warming up, first prompt may take about 30 seconds'}</span>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: loading ? '#fbbf24' : sandboxStatus === 'online' ? '#34d399' : '#fbbf24', boxShadow: loading ? '0 0 8px #fbbf24' : 'none' }} />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Sandbox"
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(30, 41, 59, 0.8)',
                  border: '1px solid rgba(71, 85, 105, 0.6)',
                  color: '#cbd5e1',
                  fontSize: '16px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ✕
              </button>
            </div>

            {/* Title & Subtitle */}
            <h2 style={{ fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em', color: '#ffffff', margin: '0 0 6px 0' }}>
              Interactive AI Workflow Canvas
            </h2>
            <p style={{ fontSize: '13px', color: '#94a3b8', margin: '0 0 20px 0' }}>
              Test live n8n node execution telemetry, agent reasoning, and portfolio responses in real time.
            </p>

            {/* 3. Visual n8n Node Architecture Canvas */}
            <div
              style={{
                padding: '18px',
                borderRadius: '12px',
                backgroundColor: '#070b14',
                backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
                backgroundSize: '16px 16px',
                border: '1px solid rgba(30, 41, 59, 0.95)',
                marginBottom: '22px',
                overflowX: 'auto'
              }}
            >
              <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#64748b', marginBottom: '12px' }}>
                N8N WORKFLOW TOPOLOGY
              </div>

              <div style={{ position: 'relative', width: '820px', height: '310px' }}>
                <svg width="820" height="310" style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}>
                  <defs>
                    <marker id="topoArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M0,0 L10,5 L0,10 z" fill="#64748b" />
                    </marker>
                  </defs>
                  {topoEdges.map((e, i) => (
                    <path
                      key={i}
                      d={e.d}
                      fill="none"
                      stroke={edgeColorFor(e)}
                      strokeWidth="2"
                      strokeDasharray={e.dashed ? '5 4' : undefined}
                      markerEnd="url(#topoArrow)"
                      style={{ transition: 'stroke 0.3s ease' }}
                    />
                  ))}
                </svg>

                {topoNodes.map((n) => {
                  const s = topoState(n.id);
                  return (
                    <div
                      key={n.id}
                      style={{
                        position: 'absolute',
                        left: n.x,
                        top: n.y,
                        width: '130px',
                        height: '64px',
                        boxSizing: 'border-box',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        backgroundColor: '#111827',
                        border: `1.5px solid ${s.border}`,
                        boxShadow: s.glow,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        transition: 'all 0.3s ease'
                      }}
                    >
                      <div
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '8px',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '13px',
                          fontWeight: 700,
                          backgroundColor: `${n.color}20`,
                          border: `1px solid ${n.color}60`,
                          color: n.color
                        }}
                      >
                        {n.icon}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '11px', fontWeight: 600, color: '#f8fafc', lineHeight: 1.2 }}>{n.title}</div>
                        <div style={{ fontSize: '9px', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.sub}</div>
                      </div>
                      <span
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          width: '6px',
                          height: '6px',
                          borderRadius: '50%',
                          backgroundColor: s.dot
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quick Prompts */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
              <span style={{ fontSize: '12px', color: '#94a3b8', marginRight: '4px' }}>Quick Prompts:</span>
              {quickPrompts.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={loading}
                  onClick={() => handleRunAgent(null, preset)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '9999px',
                    fontSize: '12px',
                    backgroundColor: 'rgba(30, 41, 59, 0.75)',
                    color: '#cbd5e1',
                    border: '1px solid rgba(51, 65, 85, 0.85)',
                    cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>

            {/* Prompt Input Form */}
            <form onSubmit={handleRunAgent} style={{ display: 'flex', gap: '12px', marginBottom: '22px', flexWrap: 'wrap' }}>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask about certifications, enterprise delivery, or AI architecture..."
                disabled={loading}
                style={{
                  flex: 1,
                  minWidth: '240px',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  backgroundColor: '#090d16',
                  border: '1px solid rgba(51, 65, 85, 0.85)',
                  fontSize: '14px',
                  color: '#ffffff',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: '12px 22px',
                  borderRadius: '10px',
                  backgroundColor: '#10b981',
                  color: '#030712',
                  fontWeight: 700,
                  fontSize: '14px',
                  border: 'none',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.65 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  minWidth: '125px',
                  boxShadow: '0 0 20px rgba(16, 185, 129, 0.25)'
                }}
              >
                {loading ? <span>Running...</span> : <span>Execute &rarr;</span>}
              </button>
            </form>

            {/* Telemetry & Output Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '18px' }}>
              {/* Left Panel: Telemetry */}
              <div style={{ padding: '18px', borderRadius: '12px', backgroundColor: '#090d16', border: '1px solid rgba(30, 41, 59, 0.9)', display: 'flex', flexDirection: 'column' }}>
                <h3 style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#22d3ee', margin: '0 0 14px 0' }}>
                  WORKFLOW NODE TELEMETRY
                </h3>

                {loading ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 0' }}>
                    <div style={{ height: '34px', borderRadius: '8px', backgroundColor: 'rgba(30, 41, 59, 0.5)' }} />
                    <div style={{ height: '34px', borderRadius: '8px', backgroundColor: 'rgba(30, 41, 59, 0.5)' }} />
                    <div style={{ height: '34px', borderRadius: '8px', backgroundColor: 'rgba(30, 41, 59, 0.5)' }} />
                  </div>
                ) : response?.executionSteps ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {response.executionSteps.map((step, idx) => {
                      const isError = step.status === 'error';
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '10px 14px',
                            borderRadius: '8px',
                            backgroundColor: '#111827',
                            borderLeft: `2px solid ${isError ? '#f43f5e' : '#34d399'}`
                          }}
                        >
                          <span style={{ fontSize: '13px', fontWeight: 500, color: '#e2e8f0' }}>{step.node}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: isError ? '#f43f5e' : '#34d399' }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: '13px', color: '#64748b', padding: '20px 0' }}>
                    Awaiting execution sequence...
                  </div>
                )}
              </div>

              {/* Right Panel: Agent Output */}
              <div style={{ padding: '18px', borderRadius: '12px', backgroundColor: '#090d16', border: '1px solid rgba(30, 41, 59, 0.9)', display: 'flex', flexDirection: 'column' }}>
                <h3 style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#c084fc', margin: '0 0 14px 0' }}>
                  AGENT OUTPUT RESPONSE
                </h3>

                <div
                  style={{
                    flex: 1,
                    padding: '14px',
                    borderRadius: '8px',
                    border: '1px dashed rgba(30, 41, 59, 0.9)',
                    backgroundColor: '#0b101b',
                    fontSize: '13px',
                    color: '#cbd5e1',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                    overflowY: 'auto',
                    maxHeight: '240px',
                    boxSizing: 'border-box'
                  }}
                >
                  {loading ? (
                    <span style={{ color: '#94a3b8' }}>Inferencing via n8n agent pipeline...</span>
                  ) : response?.output ? (
                    response.output
                  ) : (
                    <span style={{ color: '#64748b' }}>Type a prompt or click a quick preset above to execute your live n8n AI workflow.</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default AgentSandboxWidget;
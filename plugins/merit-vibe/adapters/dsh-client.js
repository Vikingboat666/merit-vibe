window.__ModuleLoader__.load({ id:'dsh-merit-vibe-navigation', factory:() => ({
  inject:['uiWorkspace','layout'],
  apply(ctx) {
    if (location.protocol !== 'dsh-app:') return;
    let disposed = false, busy = false, handled = '';
    let reporting = false, dirty = false;
    let attentionError = '';
    const workspace = ctx.get('uiWorkspace');
    const layout = ctx.get('layout');
    const reportAttention = async () => {
      if (disposed) return;
      if (reporting) { dirty = true; return; }
      reporting = true;
      try {
        const sessionId = workspace.selection.getSnapshot().sessionId || null;
        const focused = document.visibilityState === 'visible' && document.hasFocus() &&
          layout.panelInfo.getSnapshot().activePanelId === null &&
          !document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]');
        const response = await fetch('/merit-vibe/attention', { method:'POST', credentials:'same-origin', signal:AbortSignal.timeout(1500), headers:{'Content-Type':'application/json'}, body:JSON.stringify({sessionId, focused}) });
        if (!response.ok) throw new Error('Attention report HTTP ' + response.status);
        attentionError = '';
      } catch (error) { attentionError = String(error?.message || error).slice(0,160); } finally {
        reporting = false;
        if (dirty) { dirty = false; void reportAttention(); }
      }
    };
    const tick = async () => {
      if (disposed || busy) return;
      busy = true;
      try {
        const response = await fetch('/merit-vibe/navigation?clientVersion=0.4.3&attentionError=' + encodeURIComponent(attentionError), { credentials:'same-origin', signal:AbortSignal.timeout(3000) });
        if (!response.ok) return;
        const request = await response.json();
        if (!request || request.requestId === handled) return;
        // Only select existing, non-archived conversations known to this host.
        if (!workspace.sessions.list.getSnapshot().byId[request.sessionId] || workspace.workspaces.list.getSnapshot().archivedSessionIds.includes(request.sessionId)) return;
        workspace.openSession(request.sessionId);
        if (workspace.selection.getSnapshot().sessionId !== request.sessionId) return;
        const ack = await fetch('/merit-vibe/navigation', { method:'POST', credentials:'same-origin', signal:AbortSignal.timeout(3000), headers:{'Content-Type':'application/json'}, body:JSON.stringify({requestId:request.requestId, sessionId:request.sessionId, selected:true}) });
        if (ack.ok) handled = request.requestId;
      } catch {} finally { busy = false; }
    };
    const timer = setInterval(() => { void tick(); void reportAttention(); }, 500);
    // Run immediately when dsh://open wakes a throttled background window.
    const wake = () => { void tick(); void reportAttention(); };
    window.addEventListener('focus', wake);
    window.addEventListener('blur', reportAttention);
    document.addEventListener('visibilitychange', wake);
    const stopSelection = workspace.selection.subscribe(reportAttention);
    const stopPanel = layout.panelInfo.subscribe(reportAttention);
    void tick();
    void reportAttention();
    ctx.on('dispose', () => {
      disposed = true; clearInterval(timer);
      window.removeEventListener('focus', wake);
      window.removeEventListener('blur', reportAttention);
      document.removeEventListener('visibilitychange', wake);
      stopSelection(); stopPanel();
    });
  }
}) });

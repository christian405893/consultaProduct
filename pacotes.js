// Tabelas publicadas pelo administrador: cada uma pode ficar "offline" (copiada para o celular), "só online" ou "apagada".
//  - O adm publica a tabela atual (fica uma cópia na nuvem) e escolhe o modo de cada uma.
//  - Os celulares, quando têm internet, copiam as "offline" e apagam as "só online" e as "apagadas".
//  - Sem internet, o vendedor abre as cópias offline guardadas no aparelho (folha A4 só para consulta).
(function () {
  const $ = s => document.querySelector(s);
  const L = () => window._lojas;
  const ctx = () => { const l = L(), t = l && l.tab && l.tab(), b = l && l.be && l.be(); return t && b ? { t, b } : null; };
  const metaKey = tid => 'nce-pct-' + tid;
  const lerMeta = tid => { try { return JSON.parse(localStorage.getItem(metaKey(tid)) || '[]'); } catch { return []; } };
  const gravarMeta = (tid, l) => { try { localStorage.setItem(metaKey(tid), JSON.stringify(l)); } catch { /* sem espaço */ } };
  const novoV = () => Date.now().toString(36).padStart(9, '0');
  const eAdm = () => { const l = L(); return !!(l && l.papel && l.papel() === 'adm'); };

  /* ---------- cópias guardadas no aparelho (banco próprio, não mexe na tabela principal) ---------- */
  let dbp = null;
  const abrirDb = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('consulta-pacotes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'k' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }));
  const rq = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const dbOp = async (modo, fn) => { const d = await abrirDb(); return rq(fn(d.transaction('p', modo).objectStore('p'))); };
  const dbGet = k => dbOp('readonly', s => s.get(k));
  const dbPut = o => dbOp('readwrite', s => s.put(o));
  const dbDel = k => dbOp('readwrite', s => s.delete(k));
  const dbTodos = tid => dbOp('readonly', s => s.getAll()).then(l => l.filter(x => x.tid === tid));

  /* ---------- sincronização (com internet) ---------- */
  let ocupado = false;
  async function sincronizar() {
    const c = ctx(); if (!c || ocupado || !navigator.onLine) { pintar(); return; }
    ocupado = true;
    try {
      const { t, b } = c;
      const lista = await b.listarPacotes(t.tid);
      gravarMeta(t.tid, lista);
      const locais = await dbTodos(t.tid), ids = new Set(lista.map(p => p.id));
      for (const l of locais) if (!ids.has(l.id)) await dbDel(l.k);
      for (const p of lista) {
        const k = t.tid + '|' + p.id, loc = locais.find(l => l.k === k);
        if (p.modo === 'offline') {
          if (!loc || loc.v !== p.v) {
            const full = await b.obterPacote(t.tid, p.id);
            await dbPut({ k, tid: t.tid, id: p.id, v: p.v, rotulo: p.rotulo, dia: p.dia, itens: JSON.parse(full.json || '[]') });
          }
        } else if (loc) await dbDel(k);
      }
    } catch (e) { /* sem internet ou sem permissão: mantém o que já está no aparelho */ if (e && e.status === 403) pctMsg('A nuvem não deixou ler as tabelas publicadas (falta a regra "pacotes", veja NUVEM-LEIA-ME.txt).', true); }
    ocupado = false; pintar();
  }

  /* ---------- tela dos vendedores ---------- */
  async function pintar() {
    const c = ctx(), card = $('#pctCard'), box = $('#pctLista'), adm = $('#admPacotes');
    if (!c) { if (card) card.hidden = true; return; }
    const lista = lerMeta(c.t.tid), locais = new Set((await dbTodos(c.t.tid).catch(() => [])).map(l => l.id + '|' + l.v));
    if (card && box) {
      const vis = lista.filter(p => p.modo !== 'apagada');
      card.hidden = !vis.length;
      box.innerHTML = vis.map(p => {
        const tem = locais.has(p.id + '|' + p.v);
        const st = p.modo === 'offline' ? (tem ? '📴 Offline neste aparelho' : '⬇ Vai baixar quando tiver internet') : '🌐 Só com internet';
        return `<div class="pctLin"><div><b>${esc(p.rotulo)}</b><br><span class="muted">${p.n} produtos · ${st}</span></div><button class="btn" data-pct="abrir" data-id="${esc(p.id)}"${p.modo === 'offline' && !tem ? ' disabled' : ''}>Abrir</button></div>`;
      }).join('');
    }
    if (adm) {
      const nome = { offline: '📴 Disponível offline', online: '🌐 Só online', apagada: '🗑 Apagada' };
      $('#admPctLista').innerHTML = lista.length ? lista.map(p => `<div class="pctLin pct-${p.modo}"><div><b>${esc(p.rotulo)}</b><br><span class="muted">${p.n} produtos · ${nome[p.modo] || p.modo}</span></div>
        <div class="pctBt"><button class="btn${p.modo === 'offline' ? ' primary' : ''}" data-pct="offline" data-id="${esc(p.id)}">📴 Offline</button><button class="btn${p.modo === 'online' ? ' primary' : ''}" data-pct="online" data-id="${esc(p.id)}">🌐 Só online</button><button class="btn" data-pct="apagada" data-id="${esc(p.id)}"${p.modo === 'apagada' ? ' disabled' : ''}>🗑 Apagar</button></div></div>`).join('')
        : '<p class="hint">Nenhuma tabela publicada ainda. Toque em "Publicar a tabela atual".</p>';
    }
  }
  const pctMsg = (m, erro) => { const e = $('#admPctMsg'); if (e) { e.textContent = m || ''; e.className = 'hint' + (erro ? ' erro' : ''); } };

  async function abrir(id) {
    const c = ctx(); if (!c) return;
    let reg = await dbGet(c.t.tid + '|' + id).catch(() => null), itens = reg && reg.itens;
    if (!itens) {
      if (!navigator.onLine) return toast('Sem internet: essa tabela só abre online.');
      try { itens = JSON.parse((await c.b.obterPacote(c.t.tid, id)).json || '[]'); } catch (e) { return toast('Não consegui abrir: ' + (e.offline ? 'sem internet.' : e.message)); }
    }
    if (!itens.length) return toast('Tabela vazia.');
    a4Itens = itens; pintarA4(); $('#a4').hidden = false; $('#a4').scrollTop = 0;
  }

  /* ---------- tela do administrador ---------- */
  async function publicar() {
    const c = ctx(); if (!c) return pctMsg('Entre numa tabela de loja primeiro.', true);
    const its = (await todos()).filter(i => i.nce);
    if (!its.length) return pctMsg('A tabela está vazia, não há o que publicar.', true);
    const dia = its.map(i => i.dia || '').filter(Boolean).sort().pop() || hojeISO();
    const itens = its.sort((a, b) => (parseInt(a.grupo, 10) || 0) - (parseInt(b.grupo, 10) || 0) || String(a.nce).localeCompare(String(b.nce)))
      .map(i => ({ nce: i.nce, grupo: i.grupo || '', nome: i.nome || '', cor: i.cor || '', qtd: i.qtd ?? '', preco: i.preco || '', cub: i.cub || '', g1: i.g1 || '', g2: i.g2 || '', dia: i.dia || dia, defeito: 0, vend: 0 }));
    const json = JSON.stringify(itens);
    if (json.length > 900000) return pctMsg('A tabela é grande demais para publicar (' + Math.round(json.length / 1000) + ' KB).', true);
    const d = new Date(), hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const p = { id: 'p' + Date.now().toString(36), rotulo: `Tabela de ${diaBR(dia) || dia} (publicada ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hh})`, dia, modo: 'offline', n: itens.length, por: (L().vendedor() && L().vendedor().nome) || 'adm', v: novoV(), json };
    pctMsg('Publicando…');
    try { await c.b.gravarPacote(c.t.tid, p); pctMsg(`Publicada: ${itens.length} produtos. Ela já fica disponível offline nos aparelhos que abrirem com internet.`); await sincronizar(); }
    catch (e) { pctMsg('Falhou: ' + (e.offline ? 'sem internet.' : e.status === 403 ? 'a nuvem não deixou gravar (falta a regra "pacotes", veja NUVEM-LEIA-ME.txt).' : e.message), true); }
  }
  async function mudar(id, modo) {
    const c = ctx(); if (!c) return;
    if (modo === 'apagada' && !confirm('Apagar essa tabela?\n\nSai da lista e cada celular apaga a cópia offline E a tabela principal assim que abrir com internet. Eles ficam sem tabela até você importar a nova.\n\nO mesmo vale para a sua tabela neste aparelho.')) return;
    try { await c.b.definirPacote(c.t.tid, id, { modo, v: novoV() }); pctMsg({ offline: 'Agora fica disponível offline nos aparelhos.', online: 'Agora só abre com internet; os aparelhos apagam a cópia offline quando tiverem internet.', apagada: 'Apagada. Cada aparelho remove a cópia e a tabela principal quando abrir com internet.' }[modo]); await sincronizar();
      if (modo === 'apagada' && L().apagarTudo) await L().apagarTudo(false); }
    catch (e) { pctMsg('Falhou: ' + (e.offline ? 'sem internet.' : e.message), true); }
  }

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-pct]'); if (!b) return;
    const a = b.dataset.pct, id = b.dataset.id;
    if (a === 'abrir') abrir(id); else mudar(id, a);
  });
  const bp = $('#admPublicar'); if (bp) bp.onclick = publicar;
  const tentar = () => { sincronizar(); };
  window.addEventListener('online', tentar);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tentar(); });
  document.querySelectorAll('nav [data-tab]').forEach(n => n.addEventListener('click', () => setTimeout(tentar, 200)));
  [1500, 5000, 15000].forEach(ms => setTimeout(tentar, ms));
  window._pacotes = { sincronizar, publicar, mudar, abrir, pintar };
})();
